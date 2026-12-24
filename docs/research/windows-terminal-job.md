# 端末ごとの Windows Job（#34）

2026-12-19。対象は Windows x64 build 26300、Node.js 24.16.0、node-pty 1.1.0。**#35 で製品に採用した。** 通常権限の配布候補で、従来残っていた別コンソールの孫を含め、4経路とも追跡したプロセスの残存は0件だった。

## 採用判断

#27 の既定経路はコンソール PID の列挙に依存し、自然終了後に3件、ほかの3経路でも別コンソールの孫が1件残った。PID の再列挙は所有の証明にならず、再利用された PID を巻き込む危険もある。Job 単独の試作では既定の列挙処理が残った。

[ランチャー](../../app/scripts/TerminalLauncher.cs) と[端末アダプター](../../app/src/terminal/job-pty.ts)では、端末別の無名 Job と同梱 ConPTY を選ぶ。製品の既存の FolderReader と同じ Windows .NET Framework x64 コンパイラを使える。DLL と OpenConsole、配布通知が追加で必要になる。OS 標準 ConPTY に戻したり、未管理のまま CLI を起動したりする代替経路は設けない。

- CLI はシェルを経由せず、絶対パス、作業ディレクトリ、引数を分けて渡す。[PROC_THREAD_ATTRIBUTE_JOB_LIST](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute) でプロセス生成と同時に割り当てる。ランチャーは端末 Job の外に置き、許可前の取消では CLI を開始しない。
- ランチャーだけが非継承の Job ハンドルを保持する。CLI の自然終了、停止要求、パイプの読取完了や切断で TerminateJobObject を呼び、[ActiveProcesses](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_accounting_information) が2秒以内に 0 になってから結果を返す。ランチャーが先に死んでも [KILL_ON_JOB_CLOSE](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) で回収する。対象は CLI と Job を継承する子孫。既存の外部サービスに依頼した処理や、同一ユーザー権限でハンドルを奪う攻撃への隔離機構ではない。
- 制御は毎回別の名前付きパイプを使う。親 PID と起動ごとの照合値を確認し、端末出力を状態判定に使わない。CLI のコード、停止、生成失敗の Win32 エラーを分離する。起動5秒、停止3.5秒、最終報告後の PTY 終了2.5秒、PTY 終了後の報告待ち0.5秒を上限とし、欠けた通知から成功を推定しない。
- OpenConsole が起動時に送る最初の端末属性照会だけ、CLI 起動許可前に xterm 6 の応答を返す。起動確定を待つ画面からは返せず、応答なしでは開始まで約3秒かかった。
- 独立レビューで指摘された許可前の取消、終了通知欠落、ワーカー残存を修正。node-pty の DLL 経路では2件終了後も MessagePort が2件増えた。終了したプロセスのハンドル再利用を避けるため kill を再送せず、終了時に入出力だけを解放する。非公開の _agent に触れるため、node-pty 更新時には実機で再確認する。

## 検証

`app` で実行。npm 版 CLI は試験専用で、アプリに同梱しない。

```powershell
npm.cmd run build
npm.cmd install --prefix "test-results/codex npm" --no-audit --no-fund --ignore-scripts --no-save @openai/codex@0.179.0
node test/job-pty.cjs . (Get-Command codex.exe).Source "test-results/codex npm"
node --test test/terminal-service.test.cjs
```

- [実機試験](../../app/test/job-pty.cjs)で外側 Job の実プロセス数上限1による生成拒否 1816、実行ファイル不在 2、実 CLI コード 82 を区別。拒否と許可前の取消で実行マーカーなし。空引数・空白・末尾の逆斜線・引用符・日本語を照合した。
- 親を生かしたままパイプを破棄し、警告1件、終了未確認、監視した子の消滅を確認。PTY 通知だけを欠落させた場合も警告し、終了を合成しない。終了後の MessagePort と PipeWrap が基準値に戻った。端末サービス既存試験10件成功。
- 認証情報を渡さない新規プロファイルで実 Codex 0.179.0 を直接、npm ラッパー経由で起動。両方でバージョン表示、製品の引数で認証案内、100×30 から 72×22 への変更後の再描画、Ctrl+C とコード 0 の終了を確認。認証やモデルへの送信は実施していない。初回のパス比較は実体パスに統一し、初期描画とリサイズを分けるため描画が300 ms 静まるのを待ってから変更した。

## 製品への接続と配布候補（#35）

[メインプロセス](../../app/src/main.ts)は起動許可と Job の終了結果を待つ。通常終了時は全端末へ並行して停止を要求し、最大4.5秒待つ。未確認の起動、終了通知の欠落、利用者がリスクを受け入れた未確認履歴のいずれかがあれば警告し、アプリの終了コードを 1 とする。同期ネイティブ処理やダイアログを含む総時間の上限ではない。[画面](../../app/src/renderer.ts)は CLI 終了コード、個別停止、起動失敗、未確認を区別する。確認済みなら出力完了を最長2秒待って端末を閉じられる。未確認のときだけ別途リスク確認を求める。

### 回収と分離

| 操作 | 観測したプロセス数 | 従来の残存数 | 今回の残存数 | 操作前の A の出力行数 |
|---|---:|---:|---:|---:|
| 非表示 A がコード 0 で自然終了 | 6 | 3 | 0 | 負荷なし |
| A だけ停止 | 6 | 1 | 0 | 5,360 超 |
| アプリ通常終了 | 9 | 1 | 0 | 5,392 超 |
| Electron メインプロセスを強制終了 | 9 | 1 | 0 | 5,440 超 |
| 親を生かして A のパイプを切断 | 6 | 未測定 | 0 | 5,392 超 |

[監視処理](../../app/test/terminal-lifecycle.ps1)は A の模擬 CLI、子、孫、CreateNoWindow の孫、ランチャー、OpenConsole を追跡。アプリ終了時は B の模擬 CLI、ランチャー、OpenConsole も含む。操作前にイメージパス・生存・重複を検査してハンドルを保持し、外側の試験用 Job を閉じる前に最長3秒観測した。全経路で同じ codex.exe を別に起動した無関係のプロセスは生存した。A だけが終了する3経路では B と Electron の生存と B の新しい応答も確認した。強制終了ではアプリ自身からの報告を前提とせず、外部観測で判定した。

[GUI 操作](../../app/test/terminal-lifecycle.cjs)では B への Ctrl+C と割り込み後の入力も成功。通信断では追跡対象が消えても親は回収結果を取得できない。再起動制限、未確認表示、警告、利用者のリスク受諾後の再起動許可、アプリ終了時の再警告とコード 1 を確認した。受諾履歴を終了判定に含める修正は製品統合の独立レビューを反映した。通常のアプリ終了では未表示出力に関する案内とコード 0 を確認した。

### 配布物と実 CLI

- [生成処理](../../app/scripts/package-windows.cjs)で作成した展開型候補は118ファイル、376,539,313バイト。Electron 45.4.1（内蔵 Node.js 24.22.3）、アプリ、xterm 関連ファイル、FolderReader.exe、TerminalLauncher.exe、node-pty の Windows 用 JS とワーカー、conpty.node、conpty.dll、OpenConsole.exe を含む。DLL とアドオンは Electron の読み込み先、OpenConsole とランチャーはプロセスの実行元を配布パスと照合した。winpty や開発用 Electron ローダー、試験用 CLI は含めない。
- 実機の .NET Framework 4 系（Release 534296）と OS のランタイムを利用。PE インポート表で conpty.dll と OpenConsole.exe の Universal CRT 参照、OpenConsole の icu.dll と conpty.node の node.exe の遅延参照を確認した。模擬試験は PATH を模擬 CLI と System32 に限定して動作。Codex と Diversion は外部ツールで、npm 経路には別途 Node.js が必要。Windows の全ビルドやクリーン OS での動作は未確認。
- [通知一覧と照合根拠](dependency-licenses.md)に従い、候補内の7原文と Electron の LICENSE・Chromium 通知をそれぞれ出典とバイト照合。利用者向けの場所は実行ファイル横の Third-party notices.txt に記した。
- [未変更の Orcaver.exe の試験](../../app/test/candidate-terminal.ps1)では新規プロファイルを使い、対象プロセスのウィンドウだけを Windows UI Automation で操作。実 Codex の直接起動ではランチャーと CLI、npm 経由ではさらに node.exe の生存と個別停止後の終了を確認。端末を閉じてアプリも正常終了した。不正な形式の codex.exe では Windows エラー 216 が画面に表示された。実機の CLI に対するリサイズ・割り込み・終了コードは配布候補のモジュールを使う上記の端末試験で確認した。
- 4経路・通信断・負荷・画面操作の自動試験は候補のコピーで実行し、マニフェストの起動先だけを試験ドライバーに切り替えた。画面選択とダイアログへの応答を自動化した。左右の境界操作後に xterm と模擬 CLI の端末寸法が一致し、検索・プレビュー・プロジェクト切替も成功した。登録時の `fixture: response lost` は意図した選択応答喪失試験。

### 応答性能

[#25・#26 の手順と基準](windows-terminal-load.md)で各100件を送信し、入力から xterm 書き込み完了までの昇順95番目を比較した。全条件で基準の100 ms以内、未応答・誤入力・混線・計測エラーなし。条件ごとの増減は単発の測定から性能差とは断定できない。出力制御は追加していない。

| 前面の B | #25 の95番目 | 候補の95番目 | 候補の最大 |
|---|---:|---:|---:|
| B 単独 | 9.0 ms | 2.9 ms | 3.8 ms |
| 検索中（10回完走） | 3.2 ms | 3.4 ms | 6.4 ms |
| 非表示 A の連続出力中 | 0.9 ms | 1.3 ms | 1.9 ms |

A の全5,120行が順に到達し、履歴には5,029行が残った。最大未処理705バイト、負荷停止直前から終端の書き込み完了まで6.1 ms、終了時の未処理は両端末とも0。既存の全体試験288件成功。

### 配布候補の再検証

前述の npm 版 Codex を用意し、`app` で実行する。実 CLI の試験では外部の codex.exe も PATH に必要。候補と隔離プロファイルは test-results に残す。

```powershell
npm.cmd test
if ($LASTEXITCODE) { throw 'Tests failed' }
$candidate = node scripts/package-windows.cjs
if ($LASTEXITCODE) { throw 'Package failed' }
node test/job-pty.cjs "$candidate/resources/app" (Get-Command codex.exe).Source "test-results/codex npm"
if ($LASTEXITCODE) { throw 'Job probe failed' }
$env:ORCAVER_CANDIDATE = $candidate
try {
  foreach ($mode in 'REAL_CODEX','TERMINAL_LIFECYCLE','TEST_LAYOUT','SEARCH_BENCHMARK') {
    Set-Item -Path "Env:ORCAVER_$mode" -Value '1'
    try {
      powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\test\project-job.ps1
      if ($LASTEXITCODE) { throw "Failed $mode" }
    } finally { Remove-Item -LiteralPath "Env:ORCAVER_$mode" }
  }
} finally { Remove-Item Env:ORCAVER_CANDIDATE }
```
