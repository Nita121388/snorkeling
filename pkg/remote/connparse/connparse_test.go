package connparse_test

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/remote"
	"github.com/wavetermdev/waveterm/pkg/remote/connparse"
)

func TestParseURI_WSHWithScheme(t *testing.T) {
	t.Parallel()

	// Test with localhost
	cstr := "wsh://user@localhost:8080/path/to/file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "user@localhost:8080"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "user@localhost:8080/path/to/file"
	pathWithHost := c.GetPathWithHost()
	if pathWithHost != expected {
		t.Fatalf("expected path with host to be \"%q\", got \"%q\"", expected, pathWithHost)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	if len(c.GetSchemeParts()) != 1 {
		t.Fatalf("expected scheme parts to be 1, got %d", len(c.GetSchemeParts()))
	}

	// Test with an IP address
	cstr = "wsh://user@192.168.0.1:22/path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected = "/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "user@192.168.0.1:22"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "user@192.168.0.1:22/path/to/file"
	pathWithHost = c.GetPathWithHost()
	if pathWithHost != expected {
		t.Fatalf("expected path with host to be \"%q\", got \"%q\"", expected, pathWithHost)
	}
	expected = "wsh"
	if c.GetType() != expected {
		t.Fatalf("expected conn type to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	if len(c.GetSchemeParts()) != 1 {
		t.Fatalf("expected scheme parts to be 1, got %d", len(c.GetSchemeParts()))
	}
	got := c.GetFullURI()
	if got != cstr {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", cstr, got)
	}
}

func TestParseURI_WSHWindowsDrivesVirtualPath(t *testing.T) {
	t.Parallel()

	c, err := connparse.ParseURI("wsh://local//__wave_windows_drives__")
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	if c.Path != "/__wave_windows_drives__" {
		t.Fatalf("expected virtual drives path, got %q", c.Path)
	}
}

func TestParseURI_WSHRemoteShorthand(t *testing.T) {
	t.Parallel()

	// Test with a simple remote path
	cstr := "//conn/path/to/file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "conn"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://conn/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}

	// Test with a complex remote path
	cstr = "//user@localhost:8080/path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected = "path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "user@localhost:8080"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://user@localhost:8080/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}

	// Test with an IP address
	cstr = "//user@192.168.0.1:8080/path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected = "path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "user@192.168.0.1:8080"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://user@192.168.0.1:8080/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}
}

func TestParseURI_WSHCurrentPathShorthand(t *testing.T) {
	t.Parallel()

	// Test with a relative path to home
	cstr := "~/path/to/file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "~/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "current"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://current/~/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}

	// Test with a absolute path
	cstr = "/path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("expected nil, got %v", err)
	}
	expected = "/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "current"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://current/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}
}

func TestParseURI_WSHCurrentPath(t *testing.T) {
	cstr := "./Documents/path/to/file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "./Documents/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "current"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://current/./Documents/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}

	cstr = "path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected = "path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be %q, got %q", expected, c.Path)
	}
	expected = "current"
	if c.Host != expected {
		t.Fatalf("expected host to be %q, got %q", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be %q, got %q", expected, c.Scheme)
	}
	expected = "wsh://current/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be %q, got %q", expected, c.GetFullURI())
	}

	cstr = "/etc/path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected = "/etc/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be %q, got %q", expected, c.Path)
	}
	expected = "current"
	if c.Host != expected {
		t.Fatalf("expected host to be %q, got %q", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be %q, got %q", expected, c.Scheme)
	}
	expected = "wsh://current/etc/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be %q, got %q", expected, c.GetFullURI())
	}
}

func TestParseURI_WSHCurrentPathWindows(t *testing.T) {
	cstr := ".\\Documents\\path\\to\\file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := ".\\Documents\\path\\to\\file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "current"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://current/.\\Documents\\path\\to\\file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}
}

func TestParseURI_WSHLocalShorthand(t *testing.T) {
	t.Parallel()
	cstr := "/~/path/to/file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "~/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	if c.Host != "local" {
		t.Fatalf("expected host to be empty, got \"%q\"", c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}

	cstr = "wsh:///~/path/to/file"
	c, err = connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected = "~/path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	if c.Host != "local" {
		t.Fatalf("expected host to be empty, got \"%q\"", c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://local/~/path/to/file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}
}

func TestParseURI_WSHWSL(t *testing.T) {
	t.Parallel()
	cstr := "wsh://wsl://Ubuntu/path/to/file"

	testUri := func() {
		c, err := connparse.ParseURI(cstr)
		if err != nil {
			t.Fatalf("failed to parse URI: %v", err)
		}
		expected := "/path/to/file"
		if c.Path != expected {
			t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
		}
		expected = "wsl://Ubuntu"
		if c.Host != expected {
			t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
		}
		expected = "wsh"
		if c.Scheme != expected {
			t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
		}
		expected = "wsh://wsl://Ubuntu/path/to/file"
		if expected != c.GetFullURI() {
			t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
		}
	}
	t.Log("Testing with scheme")
	testUri()

	t.Log("Testing without scheme")
	cstr = "//wsl://Ubuntu/path/to/file"
	testUri()
}

func TestParseUri_LocalWindowsAbsPath(t *testing.T) {
	t.Parallel()
	cstr := "wsh://local/C:\\path\\to\\file"

	testAbsPath := func() {
		c, err := connparse.ParseURI(cstr)
		if err != nil {
			t.Fatalf("failed to parse URI: %v", err)
		}
		expected := "C:\\path\\to\\file"
		if c.Path != expected {
			t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
		}
		expected = "local"
		if c.Host != expected {
			t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
		}
		expected = "wsh"
		if c.Scheme != expected {
			t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
		}
		expected = "wsh://local/C:\\path\\to\\file"
		if c.GetFullURI() != expected {
			t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
		}
	}

	t.Log("Testing with scheme")
	testAbsPath()
	t.Log("Testing without scheme")
	cstr = "//local/C:\\path\\to\\file"
	testAbsPath()
}

func TestParseUri_LocalWindowsAbsPathWithForwardSlashes(t *testing.T) {
	t.Parallel()
	cstr := "wsh://local/E:/Code/AD/docs"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "E:/Code/AD/docs"
	if c.Path != expected {
		t.Fatalf("expected path to be %q, got %q", expected, c.Path)
	}
	expected = "wsh://local/E:/Code/AD/docs"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be %q, got %q", expected, c.GetFullURI())
	}
}

func TestParseURI_LocalWindowsRelativeShorthand(t *testing.T) {
	cstr := "/~\\path\\to\\file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "~\\path\\to\\file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "local"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "wsh"
	if c.Scheme != expected {
		t.Fatalf("expected scheme to be \"%q\", got \"%q\"", expected, c.Scheme)
	}
	expected = "wsh://local/~\\path\\to\\file"
	if c.GetFullURI() != expected {
		t.Fatalf("expected full URI to be \"%q\", got \"%q\"", expected, c.GetFullURI())
	}
}

func TestParseURI_BasicS3(t *testing.T) {
	t.Parallel()
	cstr := "profile:s3://bucket/path/to/file"
	c, err := connparse.ParseURI(cstr)
	if err != nil {
		t.Fatalf("failed to parse URI: %v", err)
	}
	expected := "path/to/file"
	if c.Path != expected {
		t.Fatalf("expected path to be \"%q\", got \"%q\"", expected, c.Path)
	}
	expected = "bucket"
	if c.Host != expected {
		t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
	}
	expected = "bucket/path/to/file"
	pathWithHost := c.GetPathWithHost()
	if pathWithHost != expected {
		t.Fatalf("expected path with host to be \"%q\", got \"%q\"", expected, pathWithHost)
	}
	expected = "s3"
	if c.GetType() != expected {
		t.Fatalf("expected conn type to be \"%q\", got \"%q\"", expected, c.GetType())
	}
	if len(c.GetSchemeParts()) != 2 {
		t.Fatalf("expected scheme parts to be 2, got %d", len(c.GetSchemeParts()))
	}
}

func TestParseURI_S3BucketOnly(t *testing.T) {
	t.Parallel()

	testUri := func(cstr string, pathExpected string, pathWithHostExpected string) {
		c, err := connparse.ParseURI(cstr)
		if err != nil {
			t.Fatalf("failed to parse URI: %v", err)
		}
		if c.Path != pathExpected {
			t.Fatalf("expected path to be \"%q\", got \"%q\"", pathExpected, c.Path)
		}
		expected := "bucket"
		if c.Host != expected {
			t.Fatalf("expected host to be \"%q\", got \"%q\"", expected, c.Host)
		}
		pathWithHost := c.GetPathWithHost()
		if pathWithHost != pathWithHostExpected {
			t.Fatalf("expected path with host to be \"%q\", got \"%q\"", expected, pathWithHost)
		}
		expected = "s3"
		if c.GetType() != expected {
			t.Fatalf("expected conn type to be \"%q\", got \"%q\"", expected, c.GetType())
		}
		if len(c.GetSchemeParts()) != 2 {
			t.Fatalf("expected scheme parts to be 2, got %d", len(c.GetSchemeParts()))
		}
		fullUri := c.GetFullURI()
		if fullUri != cstr {
			t.Fatalf("expected full URI to be \"%q\", got \"%q\"", cstr, fullUri)
		}
	}

	t.Log("Testing with no trailing slash")
	testUri("profile:s3://bucket", "", "bucket")
	t.Log("Testing with trailing slash")
	testUri("profile:s3://bucket/", "/", "bucket/")
}

// TestParseSSHOpts pins the user@host[:port] contract shared with
// pkg/remote.ParseOpts: the wsh CLI uses this to validate connection names
// without importing pkg/remote (SSH/SFTP).
func TestParseSSHOpts(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		input    string
		host     string
		user     string
		port     string
		wantErr  bool
		stringRe string
	}{
		{name: "bare host", input: "example.com", host: "example.com", stringRe: "example.com"},
		{name: "user@host", input: "root@example.com", host: "example.com", user: "root", stringRe: "root@example.com"},
		{name: "user@host:port", input: "root@example.com:2222", host: "example.com", user: "root", port: "2222", stringRe: "root@example.com:2222"},
		{name: "host:port", input: "example.com:2222", host: "example.com", port: "2222", stringRe: "example.com:2222"},
		{name: "domain user", input: "DOMAIN\\user@example.com", host: "example.com", user: "DOMAIN\\user", stringRe: "DOMAIN\\user@example.com"},
		{name: "ip host", input: "user@192.168.0.1", host: "192.168.0.1", user: "user", stringRe: "user@192.168.0.1"},
		{name: "port 22 is omitted by String", input: "user@example.com:22", host: "example.com", user: "user", port: "22", stringRe: "user@example.com"},
		{name: "empty input is invalid", input: "", wantErr: true},
		{name: "spaces are invalid", input: "bad host", wantErr: true},
		{name: "leading dash host is invalid", input: "-host", wantErr: true},
		{name: "empty host is invalid", input: "user@", wantErr: true},
		{name: "non numeric port is invalid", input: "user@host:port", wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			opts, err := connparse.ParseSSHOpts(tc.input)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("ParseSSHOpts(%q) expected error, got %+v", tc.input, opts)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseSSHOpts(%q) unexpected error: %v", tc.input, err)
			}
			if opts.SSHHost != tc.host {
				t.Fatalf("ParseSSHOpts(%q) host = %q, want %q", tc.input, opts.SSHHost, tc.host)
			}
			if opts.SSHUser != tc.user {
				t.Fatalf("ParseSSHOpts(%q) user = %q, want %q", tc.input, opts.SSHUser, tc.user)
			}
			if opts.SSHPort != tc.port {
				t.Fatalf("ParseSSHOpts(%q) port = %q, want %q", tc.input, opts.SSHPort, tc.port)
			}
			if got := opts.String(); got != tc.stringRe {
				t.Fatalf("SSHOpts.String() = %q, want %q", got, tc.stringRe)
			}
		})
	}
}

// TestParseSSHOptsMatchesRemoteParseOpts guards the sync requirement: for
// every valid input the two parsers must agree. It lives in connparse's
// external test package on purpose — importing pkg/remote here is the
// canary that would break if connparse ever starts depending on it.
func TestParseSSHOptsMatchesRemoteParseOpts(t *testing.T) {
	t.Parallel()

	validInputs := []string{
		"example.com",
		"root@example.com",
		"root@example.com:2222",
		"example.com:2222",
		"DOMAIN\\user@example.com",
		"user@192.168.0.1",
		"user@example.com:22",
	}
	for _, input := range validInputs {
		got, err := connparse.ParseSSHOpts(input)
		if err != nil {
			t.Fatalf("connparse.ParseSSHOpts(%q): %v", input, err)
		}
		want, err := remote.ParseOpts(input)
		if err != nil {
			t.Fatalf("remote.ParseOpts(%q): %v", input, err)
		}
		if got.SSHHost != want.SSHHost || got.SSHUser != want.SSHUser || got.SSHPort != want.SSHPort {
			t.Fatalf("parsers disagree on %q: connparse=%+v remote=%+v", input, got, want)
		}
		if got.String() != want.String() {
			t.Fatalf("String() disagrees on %q: connparse=%q remote=%q", input, got.String(), want.String())
		}
	}
}
