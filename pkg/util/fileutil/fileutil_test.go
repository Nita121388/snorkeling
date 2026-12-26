package fileutil

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAtomicWriteFile(t *testing.T) {
	tmpDir := t.TempDir()
	fileName := filepath.Join(tmpDir, "settings.json")

	err := AtomicWriteFile(fileName, []byte(`{"key":"value"}`), 0644)
	if err != nil {
		t.Fatalf("AtomicWriteFile failed: %v", err)
	}

	data, err := os.ReadFile(fileName)
	if err != nil {
		t.Fatalf("ReadFile failed: %v", err)
	}
	if string(data) != `{"key":"value"}` {
		t.Fatalf("unexpected file contents: %q", string(data))
	}
	if _, err := os.Stat(fileName + TempFileSuffix); !os.IsNotExist(err) {
		t.Fatalf("temporary file should not exist, stat err: %v", err)
	}
}

func TestAtomicWriteFileRenameErrorCleansTempFile(t *testing.T) {
	tmpDir := t.TempDir()
	fileName := filepath.Join(tmpDir, "settings.json")

	if err := os.Mkdir(fileName, 0755); err != nil {
		t.Fatalf("Mkdir failed: %v", err)
	}

	err := AtomicWriteFile(fileName, []byte(`{"key":"value"}`), 0644)
	if err == nil {
		t.Fatalf("AtomicWriteFile expected error")
	}
	if _, statErr := os.Stat(fileName + TempFileSuffix); !os.IsNotExist(statErr) {
		t.Fatalf("temporary file should be removed on rename error, stat err: %v", statErr)
	}
}

func TestDetectMimeTypeRecognizesSRT(t *testing.T) {
	tmpDir := t.TempDir()
	fileName := filepath.Join(tmpDir, "captions.srt")

	err := os.WriteFile(fileName, []byte("1\n00:00:01,000 --> 00:00:02,000\nHello\n"), 0644)
	if err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}

	mimeType := DetectMimeType(fileName, nil, false)
	if mimeType != "application/x-subrip" {
		t.Fatalf("DetectMimeType returned %q, expected application/x-subrip", mimeType)
	}
}

func TestDetectMimeTypeRecognizesTextSourceExtensions(t *testing.T) {
	tests := []struct {
		name     string
		expected string
	}{
		{"Component.vue", "text/x-vue"},
		{"Component.svelte", "text/x-svelte"},
		{"page.astro", "text/x-astro"},
		{"module.cts", "text/typescript"},
		{"schema.prisma", "text/x-prisma"},
		{"service.proto", "text/x-protobuf"},
		{"main.tf", "text/x-terraform"},
		{"flake.nix", "text/x-nix"},
	}

	tmpDir := t.TempDir()
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fileName := filepath.Join(tmpDir, test.name)
			err := os.WriteFile(fileName, []byte("text source\n"), 0644)
			if err != nil {
				t.Fatalf("WriteFile failed: %v", err)
			}

			mimeType := DetectMimeType(fileName, nil, false)
			if mimeType != test.expected {
				t.Fatalf("DetectMimeType returned %q, expected %q", mimeType, test.expected)
			}
		})
	}
}

func TestDetectMimeTypeRecognizesTextFileNames(t *testing.T) {
	tests := []struct {
		name     string
		expected string
	}{
		{"Dockerfile", "text/plain"},
		{"Makefile", "text/x-makefile"},
		{"Justfile", "text/plain"},
		{"Procfile", "text/plain"},
		{".env", "text/plain"},
		{".env.local", "text/plain"},
		{".env.production", "text/plain"},
		{".gitignore", "text/plain"},
		{".dockerignore", "text/plain"},
		{".editorconfig", "text/plain"},
		{".npmrc", "text/plain"},
	}

	tmpDir := t.TempDir()
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fileName := filepath.Join(tmpDir, test.name)
			err := os.WriteFile(fileName, []byte("text source\n"), 0644)
			if err != nil {
				t.Fatalf("WriteFile failed: %v", err)
			}

			mimeType := DetectMimeType(fileName, nil, false)
			if mimeType != test.expected {
				t.Fatalf("DetectMimeType returned %q, expected %q", mimeType, test.expected)
			}
		})
	}
}

func TestDetectMimeTypeBinarySniff(t *testing.T) {
	tmpDir := t.TempDir()

	// NUL-containing binary with unknown extension must not masquerade as text ("").
	binPath := filepath.Join(tmpDir, "model.unknownbin")
	if err := os.WriteFile(binPath, []byte{0x7f, 'E', 'L', 'F', 0x00, 0x01, 0x02}, 0644); err != nil {
		t.Fatalf("write bin: %v", err)
	}
	if got := DetectMimeType(binPath, nil, true); got != "application/octet-stream" {
		t.Fatalf("binary sniff got %q, want application/octet-stream", got)
	}

	// Plain text with unknown extension and high-bit UTF-8 chars stays "" for text fallback.
	txtPath := filepath.Join(tmpDir, "notes.customtxt")
	if err := os.WriteFile(txtPath, []byte("hello world\n中文内容\nline 3\n"), 0644); err != nil {
		t.Fatalf("write txt: %v", err)
	}
	if got := DetectMimeType(txtPath, nil, true); got == "application/octet-stream" {
		t.Fatalf("plain UTF-8 text should not be flagged as application/octet-stream")
	}

	// UTF-16 LE BOM text contains NULs but must not be flagged as binary.
	utf16Path := filepath.Join(tmpDir, "legacy.u16")
	if err := os.WriteFile(utf16Path, []byte{0xFF, 0xFE, 'h', 0x00, 'i', 0x00}, 0644); err != nil {
		t.Fatalf("write utf16: %v", err)
	}
	if got := DetectMimeType(utf16Path, nil, true); got == "application/octet-stream" {
		t.Fatalf("UTF-16 BOM text should not be flagged as binary")
	}

	// High density of control chars (>5%) is flagged as binary.
	ctrlPath := filepath.Join(tmpDir, "weird.ctrl")
	ctrlData := []byte{0x01, 0x02, 0x03, 0x04, 'a', 'b', 'c', 'd', 'e', 'f'}
	if err := os.WriteFile(ctrlPath, ctrlData, 0644); err != nil {
		t.Fatalf("write ctrl: %v", err)
	}
	if got := DetectMimeType(ctrlPath, nil, true); got != "application/octet-stream" {
		t.Fatalf("control-char file got %q, want application/octet-stream", got)
	}
}

func TestDetectMimeTypeWithDirEntRecognizesTextFileNames(t *testing.T) {
	tmpDir := t.TempDir()
	fileName := filepath.Join(tmpDir, "Component.vue")
	err := os.WriteFile(fileName, []byte("<template />\n"), 0644)
	if err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}

	dirEntries, err := os.ReadDir(tmpDir)
	if err != nil {
		t.Fatalf("ReadDir failed: %v", err)
	}
	if len(dirEntries) != 1 {
		t.Fatalf("expected one dir entry, got %d", len(dirEntries))
	}

	mimeType := DetectMimeTypeWithDirEnt(fileName, dirEntries[0])
	if mimeType != "text/x-vue" {
		t.Fatalf("DetectMimeTypeWithDirEnt returned %q, expected text/x-vue", mimeType)
	}
}
