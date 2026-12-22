# 發送失敗的說明文字

- 文字在 `lib.ps1` 的 `SendFailureTexts`，README「給其他程式呼叫」的表是同一套，由單元測試比對。beanfun-launcher 用 `reason` 顯示同一套文字，它的測試會讀 README 的表，所以改字要兩邊一起改，表的三欄格式也不能變。
- 直接用腳本的人和 launcher 的使用者都會看到這些文字，所以不寫只有其中一方適用的步驟（例如「重新執行 install.ps1」「重新下載設定檔」），統一說「重新套用」。
