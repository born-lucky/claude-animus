<div align="center">

[English](README.md) · **日本語**

<img src="media/animus-icon.png" width="88" alt="Claude Animus のアイコン">

# Claude Animus

**Claude の返事を、Anima が声で。**<br>
アニメ調のコンパニオン「Anima（アニマ）」が Claude Code の返事を読み上げ、あなたの声の返事も聞き取ります。<br>
「Animus（アニムス）」は、すべてのチャットとエージェントをひとつのガラスの窓にまとめます。

<img src="media/hero-ja.webp" alt="ギャラリーを開いた Animus のウィンドウと、手を振りながら英語で作業結果を伝える Anima">

![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-3E8ECB)
![Claude Code 対応](https://img.shields.io/badge/Claude%20Code-%E5%AF%BE%E5%BF%9C-6FB3E0)
![音声処理は PC 内](https://img.shields.io/badge/%E9%9F%B3%E5%A3%B0%E5%87%A6%E7%90%86-PC%20%E5%86%85%E3%81%A7%E5%AE%8C%E7%B5%90-8CC8EE)
![MIT](https://img.shields.io/badge/code-MIT-A9D6F2)

[インストール](#インストール) · [Claude Code に任せる](#claude-code-に任せる) · [自分のアバターを使う](#自分のアバターを使う) · [英語の README（詳細）](README.md) · [開発に参加する](CONTRIBUTING.ja.md)

</div>

> [!IMPORTANT]
> **Anima の声、音声認識、ウェイクワードは、今のところ英語のみです。** 日本語の返事は正しく読み上げられません。アプリの画面とインストーラーも英語です。日本語対応を一緒に作ってくれる方を探しています。くわしくは [CONTRIBUTING.ja.md](CONTRIBUTING.ja.md) をご覧ください。

> **お知らせ（12 月 22 日）:** 現在のダウンロード（v1.2.0）は、新しい PC では正しくインストールできません（Python が見つからず、Anima が話しません）。修正したインストーラーをまもなく公開しますので、それまでお待ちください。

## できること

Claude に作業を頼んで、画面から目を離す。終わると Anima が画面の端に現れて、結果を声で教えてくれます。そのまま声で返事をすれば、話しかけてきたチャットに届きます。

**Anima（コンパニオン）**

- **返事を読み上げます。** 口の動きと字幕つきで、作業の途中に Claude が書いた文章も読みます。
- **声を聞き取ります。** Ctrl を軽く押して話す、キーを押しながら話す、「Hey Anima」と呼ぶ、文字で入力する、のどれでも返事ができます。
- **返事を正しいチャットに届けます。** ターミナル、Claude アプリ、クラウドのセッションに対応しています。
- **ゲームの邪魔をしません。** フルスクリーンのゲーム中は姿も声も出さず、終わってからまとめて知らせます。
- **気分があります。** お礼を言うと踊ります。モーションキャプチャーのダンスは 13 種類です。
- **つかんで動かせます。** 新しいアバターアプリ（プレビュー版）では、Anima がガラスのチャット欄の上に立ちます。手や腕を引っぱったり、踊らせたりできます。
- **自分好みにできます。** 名前や声の配合を変えたり、[手持ちの VRM アバター](#自分のアバターを使う)を読み込んだりできます。

**Animus（ウィンドウ）**

- **Feed と Gallery:** チャットが作った画像、ページ、ファイルを一か所で見られます。
- **Studio:** 全プロジェクトの Claude ワーカーと、返事を待っているものがわかります。
- **Changes:** Git プロジェクトの変更履歴を読みやすく表示します。
- **Mind と Notes:** リマインダー、習慣、Obsidian と連携するノートを管理します。
- **お知らせカード:** チャットが許可や返事を待っていると、内容をカードで表示します。質問にはカードの上で答えられます。承認や送信ができるのは、あなた自身の操作だけです。

<img src="anima-studio/studio.webp" alt="Animus Studio の画面。2 つのワーカーが返事を待ち、3 つのプロジェクトのタスクが並んでいる">

<sub>画面のデータはサンプルです。いちばん上の画像は、スクリーンショットと同梱アバターのレンダリングを組み合わせたものです。</sub>

## 日本語への対応状況

| | 英語 | 日本語 |
|---|---|---|
| README と参加ガイド | 対応 | 対応 |
| Anima の声 | 対応 | 未対応 |
| 音声認識とウェイクワード | 対応 | 未対応 |
| アプリの画面とインストーラー | 対応 | 未対応 |

## 必要なもの

- Windows 10 または 11（管理者権限は不要）
- [Claude Code](https://claude.com/claude-code)（インストールとサインインを済ませておいてください。今のログインをそのまま使うので、別の API キーは不要です）
- Node.js 20 以降: `winget install OpenJS.NodeJS.LTS`
- Python 3.10〜3.13: `winget install Python.Python.3.12`
- 約 2.5 GB の空き容量
- マイク（声で返事をする場合のみ）

## インストール

PowerShell で次を実行します。

```powershell
git clone https://github.com/born-lucky/claude-animus "$env:USERPROFILE\claude-animus"
cd "$env:USERPROFILE\claude-animus"
powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoAiri
```

Git を使わない場合は、[最新リリース](https://github.com/born-lucky/claude-animus/releases/latest)の zip をダウンロードし、今後も残しておくフォルダーに展開して、**Install Claude Animus.cmd** をダブルクリックしてください。

これで Anima のアバターアプリ（スタートメニューの **Anima**）と Animus（同じく **Animus**）が入ります。ほかの設定は不要です。音声入力が不要なら `-NoListen`、Anima だけを使うなら `-NoAnimus` を付けてください。

以前からある [AIRI](https://github.com/moeru-ai/airi) で Anima を表示したい場合は、`-NoAiri` の代わりに `-InstallAiri` を付け、[AIRI の設定](#airi-の設定)を行ってください。

## Claude Code に任せる

ターミナルで `claude` を起動し、次の文章を貼り付けてください。

```text
この Windows PC に Claude Animus（Animus アプリと、デスクトップのコンパニオン Anima）を
インストールしてください。説明はすべて日本語でお願いします。
1. https://github.com/born-lucky/claude-animus を %USERPROFILE%\claude-animus に clone する
   （すでにある場合は git pull する）。始める前に CLAUDE.md と avatar-app/README.md を読む。
2. Node.js 20 以降と Python 3.10〜3.13 があるか確認する。なければ winget で入れる
   （OpenJS.NodeJS.LTS、Python.Python.3.12）。新しいターミナルが必要なら教える。
3. powershell -ExecutionPolicy Bypass -File install.ps1 -NoAiri を実行し、
   終わるまで待って、エラーが出たら直す。
4. Anima のアバターアプリを準備する。avatar-app で npm install を実行し、
   node avatar-app\test\test-unit.mjs で確認してから、
   powershell -ExecutionPolicy Bypass -File avatar-app\glass-box\build.ps1 でチャット欄をビルドする。
   すでに bridge.mjs、settings.mjs、listen_server.py、KotoneStage.exe がある場合は、
   置き換える前にバックアップを取る。
5. どのアバターを使うか私に聞いてから進める。
   a) 標準の Anima（avatar\Kotone.vrm）を使う。何もしなくてよい。
   b) 自分のアバターを読み込む。.vrm ファイルの場所を私に聞き、
      node avatar-app\import-avatar.js "<ファイルの場所>" を実行して、結果を見せる。
      .fbx、.glb、.pmx の場合は、.vrm に変換する方法を 1 つずつ説明する
      （Blender と VRM アドオン、または Unity と UniVRM）。
   c) 新しく作る。VRoid Studio（無料、vroid.com）で、顔、髪、衣装、
      VRM 1.0 での書き出しまでを 1 つずつ案内する。私が終えるまで次に進まない。
      できたら b) と同じように読み込む。
   自分で作ったものでなければ、アバターの利用条件を確認するよう私に伝える。
6. avatar-app で npm start を実行し、チャット欄の上に立つ Anima が見えるか私に確認する。
7. powershell -File say.ps1 "Hi! It's me, Anima!" でテストし、声が聞こえたか私に確認する。
   次にスタートメニューから Animus を開き、ウィンドウが表示されるか確認する。
   だめなら CLAUDE.md の Troubleshooting に従う。
8. powershell -ExecutionPolicy Bypass -File self-repair\install.ps1（スキルと動作チェック）、
   続けて powershell -File doctor.ps1 を実行し、結果を見せる。
```

## 自分のアバターを使う

Anima には、VTuber のモデルで広く使われている **VRM** 形式のアバターを使えます。

- **手持ちのアバターを読み込む:** タスクトレイの Anima のアイコンを右クリックし、**Import avatar (.vrm)…** を選びます。`node avatar-app\import-avatar.js "C:\path\to\you.vrm"` でも読み込めます。元に戻すときは、同じメニューの **Use the default avatar** を選びます。
- **新しく作る:** 無料の [VRoid Studio](https://vroid.com/studio) で作り、VRM 1.0 で書き出します。上の文章を使えば、Claude Code が手順を案内します。
- **利用条件を確認する:** VRoid Hub や BOOTH で入手したアバターには、それぞれの利用条件があります。この使い方ができるか、先に確認してください。

## AIRI の設定

`-InstallAiri` でインストールした場合だけ必要です。`-NoAiri` の場合は読み飛ばしてください。AIRI の設定画面（歯車のアイコン）で、一度だけ行います。項目名は AIRI の表示言語やバージョンによって少し違うことがあります。

| 場所 | 項目 | 値 |
|---|---|---|
| Providers → Chat → **OpenAI Compatible** | Base URL | `http://127.0.0.1:8765/v1/` |
| | API key | `local` |
| Modules → **Consciousness** | Provider / Model | OpenAI Compatible / `claude-relay` |
| Providers → Speech → **OpenAI Compatible** | Base URL | `http://127.0.0.1:8766/v1/` |
| | API key | `local` |
| Modules → **Speech** | Provider / Model / Voice | OpenAI Compatible / `kotone` / `kotone` |
| **Models** | VRM model | `avatar\Kotone.vrm` を読み込んで選択 |

`Kotone` / `kotone` は Anima の以前の名前で、一部のファイル名に残っています。

声、モニター、大きさ、話すときのキー、ウェイクワード、ゲームモードなどは、`http://127.0.0.1:8765/settings` かタスクトレイのアイコンから変更できます。

## 声で返事をする

今のところ、聞き取れるのは英語だけです。日本語で返事をするときは、文字で入力してください。

| 操作 | 動作 |
|---|---|
| Anima の表示中に **Ctrl** を軽く押す | 聞き取りを始めます。話し終えると、聞き取った内容を 3 秒間表示してから送信します。もう一度押すとすぐに送信します。 |
| **右 Ctrl** を押し続ける（変更可） | 押している間だけマイクが入ります。離すと送信します。 |
| **「Hey Anima, ...」** と呼びかける | 初期設定ではオフです。 |
| 返信アイコン、または **Ctrl+Alt+R** | 文字で入力します。Enter で送信、Esc で取り消しです。 |

## 困ったとき

| 症状 | 対処 |
|---|---|
| Anima の姿が見えない | スタートメニューの **Anima** を開いてください。開かないときは、`avatar-app` フォルダーで `npm install` を実行してから `npm start` を試してください。 |
| 起動してすぐ AIRI が落ちる（EPIPE） | ターミナルからではなく、スタートメニューの **Kotone AIRI** から起動してください。 |
| Anima は出るが声がしない | `http://127.0.0.1:8766/v1/models` をブラウザーで開けるか確認します。AIRI を使っている場合は、[AIRI の設定](#airi-の設定)の Speech も確認してください。 |
| 返事のあとに何も起きない | `node tools\hook-setup.mjs status` を実行します。`http://127.0.0.1:8765/status` も開けるか確認してください。 |
| AIRI で、声は出るが姿が見えない | AIRI を閉じ、**Kotone AIRI** のショートカットから開き直してください。 |
| 日本語の返事の読み上げがおかしい | 日本語の音声にはまだ対応していません。 |

このほかの対処方法は[英語の README](README.md#troubleshooting)にあります。Claude Code でこのフォルダーを開き、日本語で「Anima の声が出ない。直して」と頼むこともできます。

## 外部に送られるもの

- **音声は PC の中で処理します。** Anima の声（Kokoro）も音声認識（Whisper）も PC 上で動き、音声データは送信しません。
- **Claude とのやり取りは通常どおりです。** 声で入力した内容も含め、メッセージはあなたの Claude アカウントを通じて Anthropic に送られます。
- **予定のリマインダーは Claude の利用枠を使います。** Animus を入れると、2 時間ごとに Claude Code（Haiku）を通じて、連携済みの Google カレンダーを確認します。止めるには `showcase\showcase.json` に `"calendar": { "enabled": false }` を設定してください。
- **お知らせカードの説明文も Claude の利用枠を使います。** PC の Claude Code が、質問ごとに一度だけ、わかりやすい説明を書きます。止めるには `bin` フォルダーに `explain.off` という空のファイルを置いてください。
- **音楽や Web 関連の機能**は、使ったときに通信します。

## ご利用の前に

- 開発初期のプロジェクトで、これまで 1 台の PC で作り、使ってきました。別の PC への新規インストールはまだ確認できていません。うまくいかないときは、[Issue](https://github.com/born-lucky/claude-animus/issues) で教えてください。日本語で大丈夫です。
- Animus の中で Anima と会話する機能と[すぐに動くコマンド](anima-commands/README.md)は、`hub/`（Anima のチャット頭脳、ポート 8770）で動きます。あなたの Claude Code のログインで考えるため、Anima へのメッセージごとに Claude の利用枠を少し使います（すぐに動くコマンドは使いません）。
- 実際の声に合わせて口を動かすには、Anima に音声を送るプログラムが別に必要です。ない場合は、文章に合わせて口を動かします。くわしくは [anima-lipsync](anima-lipsync/README.md)（英語）をご覧ください。
- クラウドのチャットにカードから返事をするには、Microsoft Edge で claude.ai にサインインしておく必要があります。

## アンインストール

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1          # フック、ショートカット、プロセス
powershell -ExecutionPolicy Bypass -File .\showcase\uninstall.ps1 # Animus アプリ
```

1 行目に `-Purge` を付けると、ダウンロードしたモデルとパッケージも削除します。

## クレジットとライセンス

コードは [MIT ライセンス](LICENSE)です。同梱のアバターは VRoid Studio で制作したもので、**別の利用条件**があります。個人の非営利利用に限り、クレジット表記が必要です。3D 表示は Moeru AI の AIRI、声は Kokoro-82M、ダンスは CMU のモーションキャプチャーデータベースと、Bandai Namco Research のモーションデータセット（CC BY-NC 4.0、非営利のみ）を利用しています。詳細は [THIRD_PARTY.md](THIRD_PARTY.md)（英語）をご覧ください。

Claude Animus は独立したプロジェクトです。Anthropic が開発、承認、後援するものではありません。「Claude」と「Claude Code」は Anthropic の商標です。
