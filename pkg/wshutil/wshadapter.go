// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshutil

import (
	"fmt"
	"reflect"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/agentaccess"
	"github.com/wavetermdev/waveterm/pkg/agentscope"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

var WshCommandDeclMap = wshrpc.GenerateWshCommandDeclMap()
var multiArgRType = reflect.TypeOf(wshrpc.MultiArg{})

// cmdMethodCache caches per reflect.Type a map of lowercase method name to the
// *reflect.Method pointer. Go methods are fixed at compile time, so each
// per-type map is built once and never mutated afterwards; the shared map is
// therefore safe for concurrent reads. Returning the cached pointer means
// repeated findCmdMethod calls return the same *reflect.Method instead of
// re-allocating one per RPC call.
var cmdMethodCache sync.Map // reflect.Type -> map[string]*reflect.Method

func getCmdMethodsForType(rtype reflect.Type) map[string]*reflect.Method {
	if cached, ok := cmdMethodCache.Load(rtype); ok {
		return cached.(map[string]*reflect.Method)
	}
	methods := make(map[string]*reflect.Method, rtype.NumMethod())
	for i := 0; i < rtype.NumMethod(); i++ {
		method := rtype.Method(i)
		methods[strings.ToLower(method.Name)] = &method
	}
	actual, _ := cmdMethodCache.LoadOrStore(rtype, methods)
	return actual.(map[string]*reflect.Method)
}

func findCmdMethod(impl any, cmd string) *reflect.Method {
	rtype := reflect.TypeOf(impl)
	return getCmdMethodsForType(rtype)[strings.ToLower(cmd)+"command"]
}

func decodeRtnVals(rtnVals []reflect.Value) (any, error) {
	switch len(rtnVals) {
	case 0:
		return nil, nil
	case 1:
		errIf := rtnVals[0].Interface()
		if errIf == nil {
			return nil, nil
		}
		return nil, errIf.(error)
	case 2:
		errIf := rtnVals[1].Interface()
		if errIf == nil {
			return rtnVals[0].Interface(), nil
		}
		return rtnVals[0].Interface(), errIf.(error)
	default:
		return nil, fmt.Errorf("too many return values: %d", len(rtnVals))
	}
}

func noImplHandler(handler *RpcResponseHandler) bool {
	handler.SendResponseError(fmt.Errorf("command %q not implemented", handler.GetCommand()))
	return true
}

func recodeCommandData(command string, data any, commandDataType reflect.Type) (any, error) {
	if command == "" || commandDataType == nil {
		return data, nil
	}
	methodDecl := WshCommandDeclMap[command]
	if methodDecl == nil {
		return data, fmt.Errorf("command %q not found", command)
	}
	commandDataPtr := reflect.New(commandDataType).Interface()
	if data != nil {
		err := utilfn.ReUnmarshal(commandDataPtr, data)
		if err != nil {
			return data, fmt.Errorf("error re-marshalling command data: %w", err)
		}
	}
	return reflect.ValueOf(commandDataPtr).Elem().Interface(), nil
}

func serverImplAdapter(impl any) func(*RpcResponseHandler) bool {
	if impl == nil {
		return noImplHandler
	}
	rtype := reflect.TypeOf(impl)
	if rtype.Kind() != reflect.Ptr && rtype.Elem().Kind() != reflect.Struct {
		panic(fmt.Sprintf("expected struct pointer, got %s", rtype))
	}
	// returns isAsync
	return func(handler *RpcResponseHandler) bool {
		cmd := handler.GetCommand()
		methodDecl := WshCommandDeclMap[cmd]
		if methodDecl == nil {
			handler.SendResponseError(fmt.Errorf("command %q not found", cmd))
			return true
		}
		rmethod := findCmdMethod(impl, cmd)
		if rmethod == nil {
			if !handler.NeedsResponse() && cmd != wshrpc.Command_Message {
				// we also send an out of band message here since this is likely unexpected and will require debugging
				handler.SendMessage(fmt.Sprintf("command %q method %q not found", handler.GetCommand(), methodDecl.MethodName))
			}
			handler.SendResponseError(fmt.Errorf("command not implemented %q", cmd))
			return true
		}
		// External-agent gate: scope + rate limit + audit, all in one place so
		// there is exactly one choke point for the control surface.
		//
		// Default-deny: agentscope.commandScopes is the whole external surface.
		// A link that authenticated with an agent token may only reach a command
		// that is listed there, or one of the connection-level plumbing calls
		// (wshactivity). Everything else — deleteblock, createblock, setconfig,
		// any future RPC someone forgets to register — is refused here instead
		// of silently skipping scope, rate limit and audit.
		grant := GetLinkGrant(handler.GetIngressLinkId())
		if required, ok := agentscope.RequiredForCommand(cmd); ok {
			if !agentscope.Allows(grant.Scopes, required) {
				auditDenied(cmd, grant, "scope "+required)
				handler.SendResponseError(fmt.Errorf("E_FORBIDDEN: command %q requires scope %q (hint: mint a token inside Snorkeling with: wsh auth grant --name <agent> --scope %s --out ~/.config/snorkeling/agent-token.json)", cmd, required, required))
				return true
			}
			if !agentaccess.Allow(grant.Jti) {
				auditDenied(cmd, grant, "rate limit")
				handler.SendResponseError(fmt.Errorf("E_FORBIDDEN: rate limit exceeded for this agent token (60/min); hint: prefer wsh ui active over polling ui state"))
				return true
			}
			// Recorded before the call: the audit answers "who touched what",
			// not "what did the handler decide".
			_ = agentaccess.AppendAudit(agentaccess.AuditEntry{
				Command:   cmd,
				AgentName: grant.AgentName,
				JtiPrefix: agentaccess.Describe(grant.Jti),
				Result:    "ok",
			})
		} else if grantIsExternal(grant) && !agentscope.IsConnectionCommand(cmd) {
			auditDenied(cmd, grant, "unregistered")
			handler.SendResponseError(fmt.Errorf("E_FORBIDDEN: command %q is not registered in agentscope (external agent surface); it needs an app-level token", cmd))
			return true
		}
		implMethod := reflect.ValueOf(impl).MethodByName(rmethod.Name)
		var callParams []reflect.Value
		callParams = append(callParams, reflect.ValueOf(handler.Context()))
		commandDataTypes := methodDecl.GetCommandDataTypes()
		if len(commandDataTypes) == 1 {
			cmdData, err := recodeCommandData(cmd, handler.GetCommandRawData(), commandDataTypes[0])
			if err != nil {
				handler.SendResponseError(err)
				return true
			}
			callParams = append(callParams, reflect.ValueOf(cmdData))
		} else if len(commandDataTypes) > 1 {
			multiArgAny, err := recodeCommandData(cmd, handler.GetCommandRawData(), multiArgRType)
			if err != nil {
				handler.SendResponseError(err)
				return true
			}
			multiArg, ok := multiArgAny.(wshrpc.MultiArg)
			if !ok {
				handler.SendResponseError(fmt.Errorf("command %q invalid multi arg payload", cmd))
				return true
			}
			if len(multiArg.Args) != len(commandDataTypes) {
				handler.SendResponseError(fmt.Errorf("command %q expected %d args, got %d", cmd, len(commandDataTypes), len(multiArg.Args)))
				return true
			}
			for idx, commandDataType := range commandDataTypes {
				cmdData, err := recodeCommandData(cmd, multiArg.Args[idx], commandDataType)
				if err != nil {
					handler.SendResponseError(err)
					return true
				}
				callParams = append(callParams, reflect.ValueOf(cmdData))
			}
		}
		if methodDecl.CommandType == wshrpc.RpcType_Call {
			rtnVals := implMethod.Call(callParams)
			rtnData, rtnErr := decodeRtnVals(rtnVals)
			if rtnErr != nil {
				handler.SendResponseError(rtnErr)
				return true
			}
			handler.SendResponse(rtnData, true)
			return true
		} else if methodDecl.CommandType == wshrpc.RpcType_ResponseStream {
			rtnVals := implMethod.Call(callParams)
			rtnChVal := rtnVals[0]
			if rtnChVal.IsNil() {
				handler.SendResponse(nil, true)
				return true
			}
			go func() {
				defer func() {
					panichandler.PanicHandler("serverImplAdapter:responseStream", recover())
				}()
				defer handler.Finalize()
				// must use reflection here because we don't know the generic type of RespOrErrorUnion
				for {
					respVal, ok := rtnChVal.Recv()
					if !ok {
						break
					}
					errorVal := respVal.FieldByName("Error")
					if !errorVal.IsNil() {
						handler.SendResponseError(errorVal.Interface().(error))
						break
					}
					respData := respVal.FieldByName("Response").Interface()
					handler.SendResponse(respData, false)
				}
			}()
			return false
		} else {
			handler.SendResponseError(fmt.Errorf("unsupported command type %q", methodDecl.CommandType))
			return true
		}
	}
}

// grantIsExternal reports whether a link authenticated with an agent token.
// An empty grant is the app-level case (the user's own WAVETERM_JWT or an
// in-process client): identity and permissions come from the verified token,
// never from anything the client declares.
func grantIsExternal(grant Grant) bool {
	return len(grant.Scopes) > 0 || grant.AgentName != "" || grant.Jti != ""
}

// auditDenied records a refused control call. Audit failures never turn a
// refusal into a different failure mode.
func auditDenied(cmd string, grant Grant, reason string) {
	_ = agentaccess.AppendAudit(agentaccess.AuditEntry{
		Command:   cmd,
		AgentName: grant.AgentName,
		JtiPrefix: agentaccess.Describe(grant.Jti),
		Result:    "denied",
		Reason:    reason,
	})
}
