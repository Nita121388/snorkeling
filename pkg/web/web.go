// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package web

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/mux"
	"github.com/wavetermdev/waveterm/pkg/aiusechat"
	"github.com/wavetermdev/waveterm/pkg/authkey"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/service/aisessionsservice"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/pslog"
	"github.com/wavetermdev/waveterm/pkg/remote/fileshare/wshfs"
	"github.com/wavetermdev/waveterm/pkg/schema"
	"github.com/wavetermdev/waveterm/pkg/service"
	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

type WebFnType = func(http.ResponseWriter, *http.Request)

const TransparentGif64 = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

// Header constants
const (
	CacheControlHeaderKey     = "Cache-Control"
	CacheControlHeaderNoCache = "no-cache"

	ContentTypeHeaderKey = "Content-Type"
	ContentTypeJson      = "application/json"
	ContentTypeBinary    = "application/octet-stream"

	ContentLengthHeaderKey = "Content-Length"
	LastModifiedHeaderKey  = "Last-Modified"

	WaveZoneFileInfoHeaderKey = "X-ZoneFileInfo"
)

const HttpReadTimeout = 5 * time.Second
const HttpWriteTimeout = 65 * time.Second
const HttpMaxHeaderBytes = 60000
const HttpTimeoutDuration = 21 * time.Second

// web:servicetimeoutms 的边界。超时只用于兜底挂死的非流式请求；大 JSONL 会话详情
// 解析确实可能超过 21s，因此允许放宽到 60s，但不允许无上限（那会让挂死请求长期占用连接）。
const HttpServiceTimeoutMinMs = 1000
const HttpServiceTimeoutMaxMs = 60_000

// serviceTimeoutDuration 解析当前生效的 /wave/ 非流式路由超时。
// 优先读 settings 的 web:servicetimeoutms（毫秒），未设置/非法时回落默认 21s，
// 并夹在 [1s, 60s] 之间。
func serviceTimeoutDuration() time.Duration {
	configured := wconfig.GetWatcher().GetFullConfig().Settings.WebServiceTimeoutMs
	if configured == nil {
		return HttpTimeoutDuration
	}
	return clampServiceTimeoutMs(*configured)
}

// clampServiceTimeoutMs 把配置的毫秒值夹到合法区间；非正值视为非法，回落默认值。
func clampServiceTimeoutMs(ms int64) time.Duration {
	if ms <= 0 {
		return HttpTimeoutDuration
	}
	if ms < HttpServiceTimeoutMinMs {
		ms = HttpServiceTimeoutMinMs
	}
	if ms > HttpServiceTimeoutMaxMs {
		ms = HttpServiceTimeoutMaxMs
	}
	return time.Duration(ms) * time.Millisecond
}

const WSStateReconnectTime = 30 * time.Second
const WSStatePacketChSize = 20

type WebFnOpts struct {
	AllowCaching bool
	JsonErrors   bool
}

func copyHeaders(dst, src http.Header) {
	for key, values := range src {
		for _, value := range values {
			dst.Add(key, value)
		}
	}
}

type notFoundBlockingResponseWriter struct {
	w       http.ResponseWriter
	status  int
	headers http.Header
}

func (rw *notFoundBlockingResponseWriter) Header() http.Header {
	return rw.headers
}

func (rw *notFoundBlockingResponseWriter) WriteHeader(status int) {
	if status == http.StatusNotFound {
		rw.status = status
		return
	}
	rw.status = status
	copyHeaders(rw.w.Header(), rw.headers)
	rw.w.WriteHeader(status)
}

func (rw *notFoundBlockingResponseWriter) Write(b []byte) (int, error) {
	if rw.status == http.StatusNotFound {
		// Block the write if it's a 404
		return len(b), nil
	}
	if rw.status == 0 {
		rw.WriteHeader(http.StatusOK)
	}
	return rw.w.Write(b)
}

func handleService(w http.ResponseWriter, r *http.Request) {
	bodyData, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "Unable to read request body", http.StatusBadRequest)
		return
	}
	defer r.Body.Close()
	if r.Method != http.MethodPost {
		http.Error(w, "Invalid request method", http.StatusMethodNotAllowed)
		return
	}
	var webCall service.WebCallType
	err = json.Unmarshal(bodyData, &webCall)
	if err != nil {
		http.Error(w, fmt.Sprintf("invalid request body: %v", err), http.StatusBadRequest)
	}

	rtn := service.CallService(r.Context(), webCall)
	jsonRtn, err := json.Marshal(rtn)
	if err != nil {
		http.Error(w, fmt.Sprintf("error serializing response: %v", err), http.StatusInternalServerError)
	}
	w.Header().Set(ContentTypeHeaderKey, ContentTypeJson)
	w.Header().Set(ContentLengthHeaderKey, fmt.Sprintf("%d", len(jsonRtn)))
	w.WriteHeader(http.StatusOK)
	w.Write(jsonRtn)
}

func marshalReturnValue(data any, err error) []byte {
	var mapRtn = make(map[string]any)
	if err != nil {
		mapRtn["error"] = err.Error()
	} else {
		mapRtn["success"] = true
		mapRtn["data"] = data
	}
	rtn, err := json.Marshal(mapRtn)
	if err != nil {
		return marshalReturnValue(nil, fmt.Errorf("error serializing response: %v", err))
	}
	return rtn
}

func handlePslog(w http.ResponseWriter, r *http.Request) {
	// Frontend renderer can't touch the fs; this endpoint lets it append
	// one line into the same ps-log file backend Go code is writing to.
	body, err := io.ReadAll(io.LimitReader(r.Body, 64*1024))
	if err != nil {
		http.Error(w, "read body: "+err.Error(), http.StatusBadRequest)
		return
	}
	line := strings.TrimRight(string(body), "\r\n")
	if line == "" {
		w.WriteHeader(http.StatusOK)
		return
	}
	// accept an optional "tag=" prefix in the body so updates carry channel context
	tag := "ps-recv"
	rest := line
	if strings.HasPrefix(line, "tag=") {
		if idx := strings.IndexByte(line, ' '); idx > 0 {
			tag = line[4:idx]
			rest = line[idx+1:]
		}
	}
	if strings.HasPrefix(strings.TrimSpace(rest), "{") {
		var event pslog.Event
		if err := json.Unmarshal([]byte(rest), &event); err != nil {
			http.Error(w, "invalid structured pslog event", http.StatusBadRequest)
			return
		}
		if event.Version != pslog.EventVersion || strings.TrimSpace(event.Name) == "" {
			http.Error(w, "unsupported structured pslog event", http.StatusBadRequest)
			return
		}
		pslog.AppendEvent(event)
		w.WriteHeader(http.StatusOK)
		return
	}
	pslog.AppendRaw(tag, "client "+rest)
	w.WriteHeader(http.StatusOK)
}

func handleWaveFile(w http.ResponseWriter, r *http.Request) {
	zoneId := r.URL.Query().Get("zoneid")
	name := r.URL.Query().Get("name")
	offsetStr := r.URL.Query().Get("offset")
	var offset int64 = 0
	if offsetStr != "" {
		var err error
		offset, err = strconv.ParseInt(offsetStr, 10, 64)
		if err != nil {
			http.Error(w, fmt.Sprintf("invalid offset: %v", err), http.StatusBadRequest)
		}
	}
	if _, err := uuid.Parse(zoneId); err != nil {
		http.Error(w, fmt.Sprintf("invalid zoneid: %v", err), http.StatusBadRequest)
		return
	}
	if name == "" {
		http.Error(w, "name is required", http.StatusBadRequest)
		return

	}
	file, err := filestore.WFS.Stat(r.Context(), zoneId, name)
	if err == fs.ErrNotExist {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		http.Error(w, fmt.Sprintf("error getting file info: %v", err), http.StatusInternalServerError)
		return
	}
	jsonFileBArr, err := json.Marshal(file)
	if err != nil {
		http.Error(w, fmt.Sprintf("error serializing file info: %v", err), http.StatusInternalServerError)
	}
	// can make more efficient by checking modtime + If-Modified-Since headers to allow caching
	dataStartIdx := file.DataStartIdx()
	if offset >= dataStartIdx {
		dataStartIdx = offset
	}
	w.Header().Set(ContentTypeHeaderKey, ContentTypeBinary)
	w.Header().Set(ContentLengthHeaderKey, fmt.Sprintf("%d", file.Size-dataStartIdx))
	w.Header().Set(WaveZoneFileInfoHeaderKey, base64.StdEncoding.EncodeToString(jsonFileBArr))
	w.Header().Set(LastModifiedHeaderKey, time.UnixMilli(file.ModTs).UTC().Format(http.TimeFormat))
	if dataStartIdx >= file.Size {
		w.WriteHeader(http.StatusOK)
		return
	}
	for offset := dataStartIdx; offset < file.Size; offset += filestore.DefaultPartDataSize {
		_, data, err := filestore.WFS.ReadAt(r.Context(), zoneId, name, offset, filestore.DefaultPartDataSize)
		if err != nil {
			if offset == 0 {
				http.Error(w, fmt.Sprintf("error reading file: %v", err), http.StatusInternalServerError)
			} else {
				// nothing to do, the headers have already been sent
				log.Printf("error reading file %s/%s @ %d: %v\n", zoneId, name, offset, err)
			}
			return
		}
		w.Write(data)
	}
}

func serveTransparentGIF(w http.ResponseWriter) {
	gifBytes, _ := base64.StdEncoding.DecodeString(TransparentGif64)
	w.Header().Set("Content-Type", "image/gif")
	w.WriteHeader(http.StatusOK)
	w.Write(gifBytes)
}

func handleLocalStreamFile(w http.ResponseWriter, r *http.Request, path string, no404 bool) {
	http.NewResponseController(w).SetWriteDeadline(time.Time{})
	if no404 {
		log.Printf("streaming file w/no404: %q\n", path)
		// use the custom response writer
		rw := &notFoundBlockingResponseWriter{w: w, headers: http.Header{}}

		// Serve the file using http.ServeFile
		path, err := wavebase.ExpandHomeDir(path)
		if err == nil {
			http.ServeFile(rw, r, filepath.Clean(path))
			// if the file was not found, serve the transparent GIF
			log.Printf("got streamfile status: %d\n", rw.status)
			if rw.status == http.StatusNotFound {
				serveTransparentGIF(w)
			}
		} else {
			serveTransparentGIF(w)
		}
	} else {
		path, err := wavebase.ExpandHomeDir(path)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
		}
		http.ServeFile(w, r, path)
	}
}

func handleStreamFileFromReader(w http.ResponseWriter, r *http.Request, path string, no404 bool) error {
	startTime := time.Now()
	rangeHeader := r.Header.Get("Range")
	log.Printf("stream-file path=%q range=%q\n", path, rangeHeader)

	writerRouteId, err := wshfs.GetConnectionRouteId(r.Context(), path)
	if err != nil {
		return err
	}

	byteRange := ""
	if rangeHeader != "" {
		stripped := strings.TrimPrefix(rangeHeader, "bytes=")
		br, parseErr := fileutil.ParseByteRange(stripped)
		if parseErr != nil || br.All {
			http.Error(w, "invalid range", http.StatusRequestedRangeNotSatisfiable)
			return nil
		}
		byteRange = stripped
	}

	bareRpc := wshclient.GetBareRpcClient()
	readerRouteId := wshclient.GetBareRpcClientRouteId()
	reader, streamMeta := bareRpc.StreamBroker.CreateStreamReader(readerRouteId, writerRouteId, 256*1024)
	defer reader.Close()
	go func() {
		<-r.Context().Done()
		reader.Close()
	}()

	data := wshrpc.CommandFileStreamData{
		Info:       &wshrpc.FileInfo{Path: path},
		ByteRange:  byteRange,
		StreamMeta: *streamMeta,
	}
	fileInfo, err := wshfs.FileStream(r.Context(), data)
	if err != nil {
		if no404 {
			serveTransparentGIF(w)
			return nil
		}
		return err
	}
	if fileInfo.NotFound {
		if no404 {
			serveTransparentGIF(w)
			return nil
		}
		http.Error(w, fmt.Sprintf("file not found: %q", path), http.StatusNotFound)
		return nil
	}
	if fileInfo.IsDir {
		http.Error(w, fmt.Sprintf("cannot stream directory: %q", path), http.StatusBadRequest)
		return nil
	}
	log.Printf("stream-file headers-ready path=%q time-to-headers=%v\n", path, time.Since(startTime))
	w.Header().Set(ContentTypeHeaderKey, fileInfo.MimeType)
	w.Header().Set("Accept-Ranges", "bytes")
	if byteRange != "" {
		br, _ := fileutil.ParseByteRange(byteRange)
		var rangeEnd int64
		if br.OpenEnd {
			rangeEnd = fileInfo.Size - 1
		} else {
			rangeEnd = br.End
		}
		w.Header().Set(ContentLengthHeaderKey, fmt.Sprintf("%d", rangeEnd-br.Start+1))
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", br.Start, rangeEnd, fileInfo.Size))
		w.WriteHeader(http.StatusPartialContent)
	} else {
		w.Header().Set(ContentLengthHeaderKey, fmt.Sprintf("%d", fileInfo.Size))
	}
	http.NewResponseController(w).SetWriteDeadline(time.Time{})
	_, copyErr := io.Copy(w, reader)
	if copyErr != nil && r.Context().Err() == nil {
		log.Printf("error streaming file %q: %v\n", path, copyErr)
	}
	return nil
}

func handleStreamLocalFile(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Query().Get("path")
	if path == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	no404 := r.URL.Query().Get("no404")
	handleLocalStreamFile(w, r, path, no404 != "")
}

func handleStreamFile(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Query().Get("path")
	if path == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	no404 := r.URL.Query().Get("no404")
	// path should already be formatted as a wsh:// URI (e.g. wsh://local/path or wsh://connection/path)
	err := handleStreamFileFromReader(w, r, path, no404 != "")
	if err != nil {
		log.Printf("error streaming file %q: %v\n", path, err)
		http.Error(w, fmt.Sprintf("error streaming file: %v", err), http.StatusInternalServerError)
	}
}

func WriteJsonError(w http.ResponseWriter, errVal error) {
	w.Header().Set(ContentTypeHeaderKey, ContentTypeJson)
	w.WriteHeader(http.StatusOK)
	errMap := make(map[string]interface{})
	errMap["error"] = errVal.Error()
	barr, _ := json.Marshal(errMap)
	w.Write(barr)
}

func WriteJsonSuccess(w http.ResponseWriter, data interface{}) {
	w.Header().Set(ContentTypeHeaderKey, ContentTypeJson)
	rtnMap := make(map[string]interface{})
	rtnMap["success"] = true
	if data != nil {
		rtnMap["data"] = data
	}
	barr, err := json.Marshal(rtnMap)
	if err != nil {
		WriteJsonError(w, err)
		return
	}
	w.WriteHeader(http.StatusOK)
	w.Write(barr)
}

type ClientActiveState struct {
	Fg     bool `json:"fg"`
	Active bool `json:"active"`
	Open   bool `json:"open"`
}

func WebFnWrap(opts WebFnOpts, fn WebFnType) WebFnType {
	return func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			recErr := panichandler.PanicHandler("WebFnWrap", recover())
			if recErr == nil {
				return
			}
			if opts.JsonErrors {
				jsonRtn := marshalReturnValue(nil, recErr)
				w.Header().Set(ContentTypeHeaderKey, ContentTypeJson)
				w.Header().Set(ContentLengthHeaderKey, fmt.Sprintf("%d", len(jsonRtn)))
				w.WriteHeader(http.StatusOK)
				w.Write(jsonRtn)
			} else {
				http.Error(w, recErr.Error(), http.StatusInternalServerError)
			}
		}()
		if !opts.AllowCaching {
			w.Header().Set(CacheControlHeaderKey, CacheControlHeaderNoCache)
		}
		w.Header().Set("Access-Control-Expose-Headers", "X-ZoneFileInfo")

		// Handle CORS preflight OPTIONS requests without auth validation
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusOK)
			return
		}

		err := authkey.ValidateIncomingRequest(r)
		if err != nil {
			w.WriteHeader(http.StatusUnauthorized)
			w.Write([]byte(fmt.Sprintf("error validating authkey: %v", err)))
			return
		}
		fn(w, r)
	}
}

func MakeTCPListener(serviceName string) (net.Listener, error) {
	serverAddr := "127.0.0.1:"
	rtn, err := net.Listen("tcp", serverAddr)
	if err != nil {
		return nil, fmt.Errorf("error creating listener at %v: %v", serverAddr, err)
	}
	log.Printf("Server [%s] listening on %s\n", serviceName, rtn.Addr())
	return rtn, nil
}

func MakeUnixListener() (net.Listener, error) {
	serverAddr := wavebase.GetDomainSocketName()
	os.Remove(serverAddr) // ignore error
	rtn, err := net.Listen("unix", serverAddr)
	if err != nil {
		return nil, fmt.Errorf("error creating listener at %v: %v", serverAddr, err)
	}
	os.Chmod(serverAddr, 0700)
	log.Printf("Server [unix-domain] listening on %s\n", serverAddr)
	return rtn, nil
}

func MakeWshRpcListener() (net.Listener, error) {
	var rtn net.Listener
	var err error
	if runtime.GOOS == "windows" {
		rtn, err = MakeTCPListener("wsh-rpc")
	} else {
		rtn, err = MakeUnixListener()
	}
	if err != nil {
		return nil, err
	}
	writeAgentRpcDiscoveryFile(rtn.Addr().String())
	return rtn, nil
}

// writeAgentRpcDiscoveryFile publishes the wsh RPC listen address for
// external-agent tokens (N66-1219): wavesrv rewrites the discovery file at
// every startup, so a Windows restart that rebinds the random port no longer
// kills every minted token. Failure is logged, never fatal: without the
// file, wsh falls back to the token's own socket, which is exactly the
// pre-N66 behavior.
func writeAgentRpcDiscoveryFile(sockName string) {
	path := wshrpc.AgentRpcSockDiscoveryPath()
	if path == "" {
		log.Printf("cannot determine wsh rpc discovery file path (no home dir)\n")
		return
	}
	if err := wshrpc.WriteAgentRpcSockDiscovery(path, sockName); err != nil {
		log.Printf("error writing wsh rpc discovery file: %v\n", err)
	}
}

const schemaPrefix = "/schema/"

// blocking
func dynamicTimeoutHandler(h http.Handler, timeoutFn func() time.Duration, msg string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.TimeoutHandler(h, timeoutFn(), msg).ServeHTTP(w, r)
	})
}

func RunWebServer(listener net.Listener) {
	gr := mux.NewRouter()

	// Streaming routes must be registered before the /wave/ prefix catch-all to bypass TimeoutHandler.
	// http.TimeoutHandler buffers the entire response before flushing, which stalls streaming.
	gr.HandleFunc("/wave/stream-local-file", WebFnWrap(WebFnOpts{AllowCaching: true}, handleStreamLocalFile))
	gr.HandleFunc("/wave/stream-file", WebFnWrap(WebFnOpts{AllowCaching: true}, handleStreamFile))
	gr.PathPrefix("/wave/stream-file/").HandlerFunc(WebFnWrap(WebFnOpts{AllowCaching: true}, handleStreamFile))
	gr.HandleFunc("/api/post-chat-message", WebFnWrap(WebFnOpts{AllowCaching: false}, aiusechat.WaveAIPostMessageHandler))
	gr.HandleFunc("/api/aisessions-chat", WebFnWrap(WebFnOpts{AllowCaching: false}, aisessionsservice.AISessionsChatStreamHandler))

	// Non-streaming /wave/ routes get timeout protection
	waveRouter := mux.NewRouter()
	waveRouter.HandleFunc("/wave/file", WebFnWrap(WebFnOpts{AllowCaching: false}, handleWaveFile))
	waveRouter.HandleFunc("/wave/pslog", WebFnWrap(WebFnOpts{JsonErrors: true, AllowCaching: false}, handlePslog))
	waveRouter.HandleFunc("/wave/service", WebFnWrap(WebFnOpts{JsonErrors: true}, handleService))
	waveRouter.HandleFunc("/wave/aichat", WebFnWrap(WebFnOpts{JsonErrors: true, AllowCaching: false}, aiusechat.WaveAIGetChatHandler))

	vdomRouter := mux.NewRouter()
	vdomRouter.HandleFunc("/vdom/{uuid}/{path:.*}", WebFnWrap(WebFnOpts{AllowCaching: true}, handleVDom))

	gr.PathPrefix("/wave/").Handler(dynamicTimeoutHandler(waveRouter, serviceTimeoutDuration, "Timeout"))
	gr.PathPrefix("/vdom/").Handler(dynamicTimeoutHandler(vdomRouter, serviceTimeoutDuration, "Timeout"))

	// Other routes without timeout
	gr.PathPrefix(schemaPrefix).Handler(http.StripPrefix(schemaPrefix, schema.GetSchemaHandler()))

	handler := http.Handler(gr)
	if wavebase.IsDevMode() {
		originalHandler := handler
		handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			if origin != "" {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			}
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Session-Id, X-AuthKey, Authorization, X-Requested-With, Accept, x-vercel-ai-ui-message-stream")
			w.Header().Set("Access-Control-Expose-Headers", "X-ZoneFileInfo, Content-Length, Content-Type, x-vercel-ai-ui-message-stream")
			w.Header().Set("Access-Control-Allow-Credentials", "true")

			if r.Method == "OPTIONS" {
				w.WriteHeader(204)
				return
			}

			originalHandler.ServeHTTP(w, r)
		})
	}
	server := &http.Server{
		ReadTimeout:    HttpReadTimeout,
		WriteTimeout:   HttpWriteTimeout,
		MaxHeaderBytes: HttpMaxHeaderBytes,
		Handler:        handler,
	}
	err := server.Serve(listener)
	if err != nil {
		log.Printf("ERROR: %v\n", err)
	}
}
