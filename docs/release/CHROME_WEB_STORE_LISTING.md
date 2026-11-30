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

Choose which sites use a proxy in Chrome. Set rules for one host or a domain
and its subdomains. Choose Auto, Proxy or Direct from the site panel. Save
records changes. Apply activates them.

Open Settings, then Overview, to set up a source. Online Antizapret can use
its provider's proxies. If the download fails, import a trusted Antizapret
PAC under Antizapret (local file) and configure your own connection. Antifilter
also needs your own proxy. For manual rules, choose Only my rules and connections.

Your selected proxy receives the destination and the traffic that its protocol
exposes. Chrome may send configured credentials to a matching proxy during
authentication. Some Chrome/PAC errors can lead to a direct connection.
Revived manages routes in the browser.

[Guide](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary) ·
[Help](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english) ·
[Privacy](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english)

## Полное описание — русский

Выбирайте, какие сайты Chrome открывает через прокси. Задавайте правила для
отдельного хоста или домена с поддоменами. В панели сайта можно выбрать «Авто»,
«Через прокси» или «Напрямую». Сохраните изменения и примените их.

Откройте «Настройки → Обзор», чтобы выбрать источник. Онлайн-источник Antizapret
может использовать прокси провайдера. Если загрузка не удалась, импортируйте
доверенный PAC через «Антизапрет (локальный файл)» и настройте своё подключение.
Для Antifilter тоже нужен свой прокси. Для ручной настройки выберите «Только мои
правила и подключения».

Прокси видит адрес назначения и доступную его протоколу часть трафика.
Chrome может передать настроенные учётные данные подходящему прокси при
авторизации. При некоторых ошибках Chrome или PAC возможно прямое соединение.
Revived управляет маршрутами в браузере.

[Руководство](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md) ·
[Помощь](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md) ·
[Приватность](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md)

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
and their provenance are in the [1.1.1 gallery](../assets/releases/1.1.1/README.md#english).
