# Orca の構造・Windows・再利用調査（Issue #3）

調査日: 2026-11-20。対象: `https://github.com/stablyai/orca` のコミット `3f2ff3288ca9c6d40dbc89df418802f6bc4afcde`（2026-11-19）。ソースを読み取り調査した。Orca のビルドや実行、Diversion 統合は行っていない。以下のソースリンクは対象コミットに固定している。

## 結論

Orca は Electron、React、TypeScript と `node-pty`、xterm を使う Windows 対応アプリだが、作業領域・変更情報の実装は Git に深く依存する。Diversion の機能と出力が確認されるまでは Git worktree や Git diff を Diversion と同等と仮定できない。MVP には、小さい独立アプリを作り、端末とプロセス管理の設計を参照する案が有力である。コードのコピーは依存範囲とライセンスの確認後に限定する。

## 構造と置換範囲

| 領域 | 確認した仕組みと根拠 | Diversion 向けの扱い |
| --- | --- | --- |
| 基盤 | [package.json](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/package.json) に Electron、React、TypeScript、`node-pty`、`@xterm/xterm` と `build:win` がある。README は Windows を対象に挙げる。 | 技術候補として参照。大規模な既存アプリ全体を前提にしない。 |
| 作業領域 | [worktree-add.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/git/worktrees/creation/worktree-add.ts) は `git worktree add`、[worktree-listing.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/git/worktrees/catalog/worktree-listing.ts) は Git worktree 情報を扱う。 | 作成・列挙・削除・ブランチ・競合解決を Git から切り離す必要がある。Diversion で独立領域が検証できなければ既存の単一領域で開始する。 |
| 状態と差分 | [status](https://github.com/stablyai/orca/tree/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/git/source-control/status) は Git porcelain を扱い、[git-blob-read.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/git/source-control/diffs/git-blob-read.ts) は `git cat-file` などで Git blob を読む。 | 取得部分・モデルを Diversion の実際の CLI/API とそのエラーに合わせて置換する。表示部も Git 固有型と依存関係の分離確認が必要。 |
| 端末・プロセス | [native-pty-spawn.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/daemon/pty-subprocess/native-pty-spawn.ts) は `node-pty` を起動。[windows-pty-job.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/windows/windows-pty-job.ts) は Windows Job と ConPTY の後始末を扱う。 | PTY と表示の分離、サイズ変更、終了通知、明示的終了時の子孫処理を設計上の参考にする。ネイティブモジュールの配布・Windows 実機検証が必要。 |
| エージェント | [agent-launch](https://github.com/stablyai/orca/tree/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/agent-launch) に起動、CLI バージョン確認、信頼設定等が分かれる。README は Codex・Claude Code を挙げる。 | 最初の対応 CLI と認証は MVP 方針で決める。実行ファイルがない場合や起動エラーは明示する。 |

## Windows 上の注意

[cross-platform-support.md](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/docs/agents-md-refs/cross-platform-support.md) はパス区切り、シェルとコマンドの区別、`.cmd` 引数処理、MSYS 子プロセスの Job からの離脱、ConPTY、EDR への配慮を指摘する。これらは Orca の設計上の注意であり、本プロジェクトでの動作保証ではない。空白・日本語のパス、CLI 不在、終了コード、アプリ終了・端末終了時の子孫、実行時依存モジュールのパッケージングを Windows で検証する。

Orca の [windows-pty-job.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/windows/windows-pty-job.ts) のコメントによれば、PTY ごとの Job はハンドルを閉じると子孫を終了する設定にはせず、シェルの正常終了時にバックグラウンド子プロセスを保持する。明示的な終了では所有 Job を終了し、使用できない場合は呼び出し元が代替処理を行う。別に端末デーモン用の kill-on-close Job を作るが、アプリ本体には割り当てず、本体のクラッシュ後もセッションを維持する設計である。デーモン自体の停止時と本体終了時を同じ挙動とみなさない。これは実装の意図であり、この調査で実機検証した結果ではない。

## 差分表示のデータ経路

1. [open-unstaged-diff.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/renderer/src/store/slices/editor/git/open-unstaged-diff.ts) の `openDiff` は `worktreeId` と相対パス、`staged` / `unstaged` を使ってエディタのタブ状態と識別子を作る。ここ自体は差分本文を取得しない。
2. [filesystem-git-status-handlers.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/ipc/filesystem/source-control/filesystem-git-status-handlers.ts) の IPC ハンドラは Git の `getDiff` を呼び、[git-blob-read.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/main/git/source-control/diffs/git-blob-read.ts) は Git オブジェクトを読み取る。取得境界には Git のステージ状態とオブジェクト ID の意味論がある。
3. 共有型 [git-diff-compare-types.ts](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/shared/git/diff/git-diff-compare-types.ts) の `GitDiffResult` は旧・新の本文、text / binary、画像などの MIME、サイズ超過を表す。型名と周辺の比較モデルは Git 固有である。[EditorDiffFileSurface.tsx](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/renderer/src/components/editor/panel/EditorDiffFileSurface.tsx) はその結果を扱い、表示用モデルキーを作る。
4. [DiffViewer.tsx](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/renderer/src/components/editor/diff/monaco-view/DiffViewer.tsx) は `originalContent` / `modifiedContent` を Monaco `DiffEditor` に渡し、サイズ超過時の代替表示やモデル管理、コメント、設定と接続する。入力は汎用的な二つの文字列だが、部品全体は Orca のストア、作業領域、コメント、テーマ等に依存している。[ImageDiffViewer.tsx](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/src/renderer/src/components/editor/diff/large-files/ImageDiffViewer.tsx) は画像表示用の別経路である。

したがって再利用する場合は、まず Diversion から取得できる旧・新の内容とエラーを確認して中立的な表示モデルへ変換し、Git 固有の `staged` / `unstaged` やコミット参照を流用しない。表示コンポーネントの独立利用には上記のストア等の切り離しとライセンス・依存確認が必要である。旧版本文が取得できない形式では差分を捏造せず、未対応を明示する。

## 再利用案の比較

| 案 | 利点 | リスク |
| --- | --- | --- |
| Orca をフォーク | 既存 UI・端末・多数の機能を利用できる可能性 | Git 前提が領域・状態・UI に広く、置換・追従範囲と検証費用が大きい。不要機能も配布対象になる。 |
| 必要部分だけ再利用 | 既存実装やテストの蓄積を活用できる可能性 | 部分ごとの依存閉包、ネイティブコード、ライセンスとアップデート追従を調査する必要がある。 |
| 新規実装し設計を参照 | MVP の範囲と Diversion 境界を明確にできる | PTY、Windows のプロセス終了やエラー処理を独自に実装・検証する費用がある。 |

現時点の推奨は新規実装を基本とし、必要に応じて依存関係を確認した小さな部分だけ再利用する案。Diversion 調査と試作の結果で見直す。

## ライセンス

対象コミットの [LICENSE](https://github.com/stablyai/orca/blob/3f2ff3288ca9c6d40dbc89df418802f6bc4afcde/LICENSE) は MIT License、著作権表示は `Copyright (c) 2026 Lovecast Inc.`。同ライセンスはソフトウェアの複製または実質的な部分に著作権表示と許諾文を含める条件を定める。コードをコピーする場合は対象版の原文を配布物に同梱し、変更箇所・出典・コミットを記録する。依存ライブラリ、ネイティブバイナリ、画像や同梱リソースは個別のライセンスを確認し、必要な通知を配布物に含める。`resources/licenses` に複数の第三者ライセンスが存在するが、これを全依存の網羅確認とは扱わない。名称・ロゴなどの利用条件も別途確認する。

## 未確認事項

- この調査では Orca の Windows ビルド、端末や CLI の起動・終了を実行していない。上記はソースから確認した事実である。
- 部分コピーに必要な依存閉包、各第三者ライセンスと配布条件は未監査。
- Diversion の実際の差分・独立領域・統合の可否は Issue #2 の検証待ち。Git と同じ意味論は仮定しない。
- アプリ終了時にプロセスを残すか停止するかは製品仕様で決定し、両方の終了経路を実機検証する必要がある。
