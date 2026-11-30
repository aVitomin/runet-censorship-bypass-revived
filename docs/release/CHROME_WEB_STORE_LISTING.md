# Chrome Web Store listing copy

Use the [current channel record](../release-current.json) for published versions and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md) for verification. The text below is prepared for the next listing edit.

## Published name

- **English:** Runet Censorship Bypass — Revived.
- **Russian:** Обход блокировок Рунета — Revived.
- Chrome reads the localized name from the package manifest. Both Revived names
  identify the existing store item.
- Keep the existing extension ID and store URL. Verify the links to the
  [guide](../user/GUIDE.md), [support](../../SUPPORT.md) and [privacy notice](PRIVACY.md).

## Short description

Independent Anticensority fork. Control website routing with Auto, Proxy and Direct rules.

Russian: Независимый форк Anticensority. Управление маршрутами сайтов: автоматически, через прокси или напрямую.

Both short descriptions come from the packaged `extDesc` locales. Chrome reads
them from the manifest. Check both locales in the candidate when changing the
[manifest description](https://developer.chrome.com/docs/extensions/reference/manifest/description).

## Long description — English

Choose which sites Chrome opens through a proxy. Set a rule for one site or a domain and its subdomains. Open the extension panel to see the current mode and switch between Auto, Proxy and Direct. Use Save and then Apply to turn on your changes.

For first-time setup, open Settings → Overview and pick a source. Online Antizapret can use the provider’s proxies. If the rules won’t download, choose Antizapret (local file), import a PAC file you trust and set up your own proxy. Antifilter also needs your own proxy. If you want to set every rule yourself, choose Only my rules and connections.

Your proxy can see where you connect and the traffic its protocol exposes. Chrome may send saved sign-in details to a matching proxy when it asks for them. Some Chrome or PAC errors can result in a direct connection.

Guide — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary
Help — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english
Privacy — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english


## Полное описание — русский

Решайте, какие сайты Chrome будет открывать через прокси. Задайте правило для одного сайта или сразу для домена со всеми поддоменами. В панели расширения видно, какой режим выбран. Там же его можно переключить на «Авто», «Через прокси» или «Напрямую». Чтобы новое правило заработало, сохраните его и нажмите «Применить».

При первом запуске откройте «Настройки → Обзор» и выберите источник. Антизапрет из интернета может работать через прокси самого сервиса. Если правила не загружаются, выберите «Антизапрет (локальный файл)», импортируйте PAC из доверенного источника и добавьте свой прокси. Для Antifilter тоже нужен свой прокси. Если хотите задавать правила сами, выберите «Только мои правила и подключения».

Прокси видит, куда вы подключаетесь. Какую часть трафика он видит, зависит от протокола. Chrome может передать данные для входа подходящему прокси, если тот их запросит. При некоторых ошибках Chrome или PAC браузер может подключиться напрямую.

Руководство — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md
Помощь — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md
Приватность — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md


## Permission justifications for the dashboard

Use the exact Chromium rows in the
[complete permission audit](PERMISSIONS_AND_PRIVACY.md#api-permissions--complete-manifest-inventory)
for `proxy`, `alarms`, `storage`, `notifications`, `webRequest`,
`webRequestAuthProvider` and `activeTab`. The host-permission table covers every
literal host grant, including `<all_urls>` and the overlapping built-in source
hosts. Firefox alone declares `dns` and `webRequestBlocking`.

Single-purpose field draft:

> Let users control browser website routing through automatic PAC rules,
> configured proxies or direct connections, with explicit application of saved
> routing settings.

Privacy-practices preparation:

- Declare **Authentication information** for configured proxy credentials and
  **Web history** for destination/request information handled for routing, even
  though there is no developer browsing-history upload. Also declare **User
  activity** for request lifecycle/error handling and connection checks: the
  current form includes network monitoring in this category. This is a mapping
  of the observed form to the package's network processing, not a claim of
  mouse/keyboard tracking. Review any other live dashboard category against the
  exact package and routed-data disclosures.
- Explain local storage, source retrieval, proxy transmission, and limited
  connection checks using the [privacy notice](PRIVACY.md). Do not certify
  “no user data handled” on the basis of local processing alone.
- Explain PAC download/browser evaluation explicitly in the remote-code field;
  prior approval applies to the reviewed package. Review the exact update and its proxy transport before certifying the submission.
- Complete Limited Use/no-sale/purpose-restriction certifications only after
  the publisher has reviewed the exact submission. This draft is not consent
  to certify on the publisher's behalf.
- Publish and verify the approved privacy notice on main before entering its
  public URL. Use the repository homepage and issue forms above; no legacy store
  listing or upstream publisher URL is a substitute.

The [privacy dashboard guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy/)
and [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/)
require accurate permission/data disclosures, including locally handled data.
Checked on 2026-10-24; reconfirm the live form before submission. The FAQ
separately discusses user-specified protocol servers and same-computer native
programs; those distinctions do not establish approval of this exact package.

## Images and submission

Use screenshots captured from the candidate in both supported languages. See the
[Chrome Web Store listing guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-listing/)
and [submission checklist](STORE_PUBLICATION_CHECKLIST.md). Historical images
and their provenance are in the [1.2.0 gallery](../assets/releases/1.2.0/README.md#english).
