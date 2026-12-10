package reminders

import (
	"bytes"
	"io/fs"
	"testing"
)

func TestScriptsHaveBOM(t *testing.T) {
	names, err := fs.Glob(Scripts, "*.ps1")
	if err != nil {
		t.Fatal(err)
	}
	if len(names) != 4 {
		t.Fatalf("腳本數量 = %d，應該是 4：%v", len(names), names)
	}
	for _, name := range names {
		data, err := Scripts.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.HasPrefix(data, []byte{0xEF, 0xBB, 0xBF}) {
			t.Errorf("%s 沒有 UTF-8 BOM，Windows PowerShell 5.1 會把中文讀成亂碼", name)
		}
	}
}
