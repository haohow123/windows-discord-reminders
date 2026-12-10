// Package reminders ships the PowerShell scripts so other programs can write them to disk and run them.
// See README "給其他程式呼叫" for the command-line interface.
package reminders

import "embed"

//go:embed send.ps1 lib.ps1 install.ps1 uninstall.ps1
var Scripts embed.FS
