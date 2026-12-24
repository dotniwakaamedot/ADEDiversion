# ADEDiversion

Windows で Diversion の作業フォルダーを開き、変更の確認と Codex CLI での作業を同じ画面で行えるデスクトップアプリです。複数のプロジェクトを切り替えても、それぞれの端末は動き続けます。

- ファイルツリーと名前検索から、UTF-8 のテキストを読み取り専用でプレビューできます。
- Diversion CLI から取得した変更一覧とファイル別の差分を表示します。
- プロジェクトごとに Codex CLI を起動し、端末の出力を確認できます。

## 起動方法

Windows x64、Node.js と npm、.NET Framework 4 系の 64 ビット版 C# コンパイラが必要です。開発時の確認環境は Node.js 24 系です。変更の表示には Diversion CLI（`dv`）、内蔵端末には Codex CLI（`codex`）を別途用意してください。

リポジトリのルートから PowerShell で実行します。

```powershell
cd app
npm.cmd ci
npm.cmd run build
npm.cmd start
```

起動後に Diversion の作業フォルダーのルートを選びます。変更の表示は読み取り専用です。**起動した Codex は作業フォルダー内のファイルを変更できます。** 別のプロジェクトに切り替えても作業は停止しません。

## 開発とテスト

`app` ディレクトリで `npm.cmd test` を実行すると、ビルドと自動テストが始まります。`npm.cmd run package:windows` で Windows x64 用の展開版を作成できます。実行ファイル名は `Orcaver.exe` です。

一部の実機試験用スクリプトでは、固定のパスをテスト用の例に置き換えています。個別の認証設定が必要な手動 GUI 試験は無効です。技術資料中の試験番号は開発時の記録です。

[操作方法と制約](app/README.md) · [ファイル検索](docs/research/windows-search.md) · [端末の終了処理](docs/research/windows-terminal-job.md) · [依存関係とライセンス](docs/research/dependency-licenses.md)
