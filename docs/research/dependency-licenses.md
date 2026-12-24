# 配布依存物のライセンス調査（Issue #1・#5・#7）

## Windows x64 配布候補（#35、2026-12-19）

[パッケージ生成](../../app/scripts/package-windows.cjs)で Electron 45.4.1、node-pty 1.1.0 と同梱 ConPTY を採用した。[実機試験と同梱物](windows-terminal-job.md)を参照。以下の旧調査で保留した ConPTY について、この候補には次を適用した。

- Microsoft 公開 NuGet とバイト照合済みの x64 版 DLL・OpenConsole に対し、同版の [Windows Terminal MIT 原文](https://github.com/microsoft/terminal/blob/v1.23.12811.0/LICENSE)と [NOTICE 全文](https://github.com/microsoft/terminal/blob/v1.23.12811.0/NOTICE.md)を保存した。バイナリ再配布に関する chromium/base/numerics 等の著作権・条件・免責、第三者の出典やライセンスへの参照を含む。ColorBrewer の項で参照する [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0.txt) も全文を同梱。CommonMark の CC BY-SA 4.0 の項が指す test/spec.txt は配布ファイル一覧に含まれない。バイナリごとの内部構成を推測して通知を削っていない。
- 上記3原文と ConPTY の2ファイル、conpty.node の SHA-256 を配布候補生成時に固定値と照合する。更新時には DLL・EXE の出典と版、同版の原文、追加条件を再調査する。`app/third_party/.gitattributes` で取得時の改行を保持する。
- xterm 本体・addon-fit・node-pty・node-addon-api は各 MIT 原文を保持し、Electron の LICENSE と LICENSES.chromium.html は実行ファイルの隣に置く。winpty のバイナリは同梱しない。公開リリースや全静的リンク成分の独立した法務監査は範囲外。

## 以下は配布候補作成前の調査

調査日: 2026-11-20。対象はこの作業領域の `app/package.json`、`app/package-lock.json`、インストール済み依存物、`app/scripts/copy-static.cjs` と現時点の `app/dist`。配布用インストーラーや最終成果物はまだ存在せず、**配布物全体のライセンス監査完了を意味しない**。本書は確認・準備事項であり、許諾文の配布そのものではない。

## 確認結果

`app` で `npm.cmd ls --omit=dev --all` を実行した結果、直接の実行時依存は `@xterm/xterm@6.0.0`、`@xterm/addon-fit@0.11.0`、`node-pty@1.1.0`、その依存は `node-addon-api@7.1.1`。Electron `45.4.1` は開発依存として宣言されているが、Electron アプリを配布する場合はそのランタイムも配布対象となる。開発依存という分類を配布対象外の証拠としない。

| 対象 | 確認した一次資料 | 配布時の確認・対応 |
|---|---|---|
| xterm.js | `app/node_modules/@xterm/xterm/LICENSE`、`package-lock.json` | MIT。`copy-static.cjs` が JS と CSS を `dist` に複製する。原文の著作権表示と許諾文を、これらを含む配布物に含める。 |
| xterm addon-fit | `app/node_modules/@xterm/addon-fit/LICENSE`、`package-lock.json` | MIT。ビルド時に JS を `dist` に複製する。xterm 本体とは著作権表示が異なるため、対応する原文を別途含める。 |
| node-pty | `app/node_modules/node-pty/LICENSE`、同 `package.json` | MIT。LICENSE は Christopher Jeffrey、Daniel Imms、Microsoft Corporation のそれぞれの表示と許諾文を含む。実際に同梱する JS・ネイティブバイナリに対し、この原文を保持する。 |
| node-addon-api | `app/node_modules/node-addon-api/LICENSE.md`、`node-pty/package.json` | MIT。パッケージまたはその実質部分を成果物に含める場合、著作権表示と許諾文を含める。ビルド時ヘッダーだけが用いられる場合を含め、最終成果物の内容に照らして判断する。 |
| Electron | `app/node_modules/electron/dist/LICENSE`、同 `LICENSES.chromium.html`、`electron/package.json` | Electron 自体は MIT。配布する Electron バイナリに対応する LICENSE を含め、同梱 Chromium 等の `LICENSES.chromium.html` を配布・利用者から参照できるようにする。個々の第三者条件は対象版の通知と実際の配布物を照合する。 |
| winpty | `app/node_modules/node-pty/deps/winpty/LICENSE`、同 `prebuilds/win32-x64` | MIT。インストール済み prebuild には `winpty.dll` と `winpty-agent.exe` がある。これら等を配布する場合は対応する著作権表示・許諾文を含める。最終配布での同梱有無は未確認。 |
| ConPTY 同梱物 | `app/node_modules/node-pty/third_party/conpty/1.23.251008001`、同 `prebuilds/win32-x64/conpty` | `conpty.dll` と `OpenConsole.exe` が存在する。該当ディレクトリには別個の LICENSE が見当たらない。node-pty タグとの一致と版情報は下記のとおり確認したが、ビルド工程・静的リンクを含む第三者条件と実際の配布方法は未確認。node-pty 全体の MIT 表示だけで第三者バイナリの条件を網羅したと断定しない。 |

### ConPTY 同梱物の追加照合（2026-11-20）

- `node-pty@1.1.0` の `third_party/conpty/1.23.251008001/win10-x64` の二つと同パッケージ `prebuilds/win32-x64/conpty` の二つを `git hash-object` で照合し、両ディレクトリでそれぞれ一致した。各 Git blob SHA-1 は `conpty.dll` が `eb66b1625cc26866f13316cfec138146dbc23d03`、`OpenConsole.exe` が `3db21937e6a868df8f89db497464f74fa1527141`。同じ SHA は [node-pty v1.1.0 の conpty.dll](https://github.com/microsoft/node-pty/blob/v1.1.0/third_party/conpty/1.23.251008001/win10-x64/conpty.dll) および [同 OpenConsole.exe](https://github.com/microsoft/node-pty/blob/v1.1.0/third_party/conpty/1.23.251008001/win10-x64/OpenConsole.exe) の GitHub 内容 API と一致した。これはインストール済みファイルが同タグの各 blob と一致する証拠であり、ビルド工程や静的リンクの完全な出典を証明するものではない。
- 両ファイルの Windows 版情報は ProductName `Windows Terminal`、CompanyName `Microsoft Corporation`、FileVersion `1.23.2510.08001`。Microsoft の [Windows Terminal v1.23.12811.0 リリース](https://github.com/microsoft/terminal/releases/tag/v1.23.12811.0) は配布バイナリ版 `1.23.251008001` を明示し、同タグの [LICENSE](https://github.com/microsoft/terminal/blob/v1.23.12811.0/LICENSE) は Microsoft 著作権表示を含む MIT 原文である。node-pty 側の [PR #811](https://github.com/microsoft/node-pty/pull/811) も同バージョンへの更新を記録する。ただし版番号の一致だけでは node-pty 同梱ファイルと当該 Terminal 配布物のバイト一致や第三者依存の条件は証明できない。正式な配布の前に実際の成果物、対象原文と第三者通知の範囲を照合する。
- Windows Terminal の同タグには第三者通知の [NOTICE.md](https://raw.githubusercontent.com/microsoft/terminal/v1.23.12811.0/NOTICE.md) も存在する。例えば `chromium/base/numerics` の項は、バイナリ再配布時の著作権表示・条件・免責文の再掲などを定める。Terminal 全体の通知にその項がある事実だけでは、今回の二つのバイナリに当該成分が含まれることや、同通知の全項が適用されることは確認できない。バイナリ別の構成・ビルド由来を確認し、該当する通知と条件を判断する。
- `node-pty` の `typings/node-pty.d.ts` と `lib/windowsPtyAgent.js` は `useConptyDll` の既定値を `false` としている。現アプリの `TerminalService` はこのオプションを指定しないため、ソース上は既定経路を使う。ただし実行時の DLL ロードや将来のパッケージ内容を調査したものではなく、同梱ファイルが配布対象外である証拠とはしない。

### Microsoft 公開パッケージとの照合（2026-11-28）

Windows Terminal `v1.23.12811.0` が公開する `Microsoft.Windows.Console.ConPTY.1.23.251008001.nupkg` を取得し、アーカイブの SHA-256 が公開値 `f7e142a99f5dfee573ace98676b3c7c2fcdb870bc90b238086a4d80a36fcf099` と一致することを確認した。アーカイブは読み取りのみで検査した。[Microsoft の公開アセットと SHA-256](https://github.com/microsoft/terminal/releases/expanded_assets/v1.23.12811.0)

| 公開パッケージ内の Windows x64 ファイル | SHA-256 |
|---|---|
| `runtimes/win-x64/native/conpty.dll` | `7c7430632052ff703540b68371ec43821820aa1335d8e11dfbcd9ff00e9daaed` |
| `build/native/runtimes/x64/OpenConsole.exe` | `d1fe7faa62f9e955e2ac2371f95d7e5513df4d496255097158f979c94782c5fc` |

両ファイルはインストール済み `node-pty@1.1.0` の `third_party/conpty/1.23.251008001/win10-x64` と `prebuilds/win32-x64/conpty` の各ファイルにバイト単位で一致した。公開パッケージの `.nuspec` は `MIT` のライセンス式を宣言している。同パッケージのアーカイブ内に独立した `LICENSE`・`NOTICE` 文書はなかった。Microsoft の同版の原文と第三者通知は確認できる。第三者通知の各項目が個別バイナリに適用されるか、最終配布物に当該バイナリを含めるかは未確認。[Microsoft のライセンス原文](https://github.com/microsoft/terminal/blob/v1.23.12811.0/LICENSE)・[同版の第三者通知](https://github.com/microsoft/terminal/blob/v1.23.12811.0/NOTICE.md)

現行 `app/dist/licenses/` の原文5件は、それぞれ対応するインストール済みファイルと SHA-256 が一致し、内容が空でないことを確認した。

記載した MIT ライセンス原文はいずれも著作権表示と許諾文を複製または実質部分に含める条件を定める。ライセンス名だけでは十分な通知にならない。Electron 同梱の `LICENSES.chromium.html` は約 5.7 MB の生成済み第三者通知であり、その存在を確認したが各項目の条件の網羅的な審査は行っていない。

### Windows x64 でのネイティブ読み込み（2026-11-28）

現行 `node-pty@1.1.0` は Windows build 18309 以降で既定の ConPTY 経路を選ぶ。ネイティブアドオンは `build/Release`、`build/Debug`、プラットフォーム別 prebuild の順に解決する。既定の `useConptyDll=false` では `conpty.node` が Windows 標準の `kernel32.dll` から ConPTY API を取得する。同梱 `conpty.dll` をアドオンの隣から読み込む分岐は `useConptyDll=true` の場合に使う。現行アプリの `TerminalService` は両オプションの既定値を使う。

並行担当が Windows x64 build 26300、製品 Electron 45.4.1、固定の模擬 CLI を使って実測した。模擬端末の準備出力後に同じ Electron プロセスハンドルを約 50 ms 間隔で2回照合した。両時点で `prebuilds/win32-x64/conpty.node` と System32 の `kernel32.dll` を確認した。パッケージ同梱の `conpty.dll` は両時点のメインプロセスに列挙されなかった。初回のパス分類失敗は Windows のパス表記を正規化して解消した。固定入出力と端末の終了通知を確認し、同じ Electron を強制終了コード 91、Job 内 0 件で回収した。

別試験では独立した Node プロセスにビルド済みの `TerminalService` を読み込み、固定の模擬子の実行中に同じ prebuild のアドオンを Windows のモジュール一覧と Node のモジュールキャッシュで確認した。観測時点の一覧には同梱 `conpty.dll` がなく、模擬端末はコード 0 で終了した。

実測は各試験の親プロセスの観測時点に限る。短時間の読み込み、子プロセスや OS 側のコンソールホスト、`OpenConsole.exe` の起動、最終配布物の中身は未確認。ConPTY API の選択はソースから確認した。

### 配布成果物で照合する一次資料

- [node-pty v1.1.0 の LICENSE](https://github.com/microsoft/node-pty/blob/v1.1.0/LICENSE) は複数の著作権表示とそれぞれの MIT 許諾文を含む。配布に必要な場合は一部の表示だけを転記せず、対象版の原文全体を保持する。winpty は独立した原文 `deps/winpty/LICENSE` も確認する。
- [Electron v45.4.1 の LICENSE](https://github.com/electron/electron/blob/v45.4.1/LICENSE) は Electron の著作権表示と MIT 許諾文を含む。これは Chromium 等の第三者通知の代わりにはならない。`LICENSES.chromium.html` は配布する Electron バイナリに付属する版を確認し、個々の条件も別途照合する。
- [Electron の公式パッケージング説明](https://www.electronjs.org/docs/latest/tutorial/application-distribution) は、Electron のバイナリ側にアプリを配置する方法と `app.asar` を使う方法を説明している。したがって、アプリの `dist` だけでなく、実際に選択したパッケージ形式から展開したファイル一式を検査対象にする。これは特定の通知配置を法的に十分と断定するものではない。

配布方式が決まったら、対象プラットフォームごとに生成物を展開し、バイナリ・同梱依存とライセンス原文の対応表を作成する。`app.asar` 内のものも一覧化し、原文の欠落・空ファイル・対象版との差異を確認する。利用者が通知を実際に参照できる経路も確認する。最終成果物がない現段階では、これらの確認は未実施である。

## 現状の不足と配布前の作業

1. `copy-static.cjs` は xterm の JS/CSS と、本体・addon・node-pty・winpty・node-addon-api の LICENSE 原文を `dist/licenses/` にコピーする。原文が欠落または空の場合はコピー前に失敗する。これは通知準備の一部であり、Electron や ConPTY 等の検査が残るため、現状を配布可能な成果物とは扱わない。
2. 配布方式と実際のファイル一覧を確定し、対象バージョンの原文、著作権表示、Electron の Chromium 通知を同梱し、利用者が閲覧できることを成果物から検査する。パッケージ生成・更新時に欠落しない仕組みを設ける。
3. `node-pty` の Windows ネイティブ prebuild、winpty、ConPTY バイナリについて最終成果物の同梱対象を確定する。Windows x64 の ConPTY 同梱物は、MIT と宣言された Microsoft 公開パッケージと一致した。最終成果物で適用される第三者条件と通知を確認する。
4. `npm.cmd ls --omit=dev --all` は npm の依存木に限定される。Electron バイナリ内の第三者成分、ネイティブバイナリの静的リンク、OS コンポーネント、配布ツール、フォント・画像などはこのコマンドだけでは網羅できない。最終成果物について別途監査する。
5. Orca のコードを利用する場合は対象版の MIT 原文と著作権表示を含める。現行 MVP で確認した出典と範囲は下記に記録する。[Orca 調査](orca.md)・[出典の照合](#2026-11-29-の出典と通知の照合)
6. アプリが利用者の既存環境から起動する `dv` と Codex CLI は、現時点でアプリに同梱していない。将来バンドルする場合、各配布条件と第三者依存を別途確認する。

開発用 TypeScript 等は、そのツールを配布しない限り実行時依存と同一視しない。ただし配布物に含まれる場合は対象バージョンの条件を確認する。調査時に `package-lock.json` には MIT、Apache-2.0、ISC、BlueOak-1.0.0 などの表示があるが、metadata の列挙はライセンス本文や実際の同梱物の監査に代わらない。

## 2026-11-29 の出典と通知の照合

当時の MVP について、`app/src`、`app/scripts`、npm の依存宣言・ロックファイル、ルートの `scripts` に含まれる89ファイルを、調査対象の Orca `3f2ff3288ca9c6d40dbc89df418802f6bc4afcde` の追跡ファイルとファイル単位で比較した。一致するファイルは0件。設計で参照した PTY 起動、Windows Job、差分モデル・表示についても、両実装の対応ファイルを照合した。npm の宣言に Orca の依存はない。照合範囲に Orca コードの取り込みを示す根拠がないため、現行 MVP で Orca 固有の MIT 通知を追加する対象は特定されていない。この比較で、改変された断片の出典まで網羅したわけではない。[Orca 調査](orca.md)

同じ MVP コミットのクリーンビルドから、xterm、addon-fit、node-pty、winpty、node-addon-api の通知原文5件を取り出し、インストール済み依存の原文と SHA-256 が一致することを確認した。配布形式と対応 Windows 下限を定めた後、配布用の成果物を展開し、実際に含まれる Electron・Chromium・ネイティブ依存の通知を確認する。
