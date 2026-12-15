# Chrome Web Store listing copy

Use the [current channel record](README.md#current-channel-status) for public
availability and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md)
for verification. The copy below is a working template for the
[existing listing](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph).
Compare it with the package and live form before submitting changes.

## Published name

- **Russian title** — Обход блокировок Рунета — Revived
- **English title** — Runet Censorship Bypass — Revived
- Chrome reads the full localized name from the manifest. Use **RCB** for the
  short name in the panel and *Revived* as the edition label.
- Keep the existing extension ID and store URL. Verify the links to the
  [guide](../user/GUIDE.md), [support](../../SUPPORT.md) and [privacy notice](PRIVACY.md).

## Short description

Выберите, какие сайты открывать через прокси. Сравнивайте правила и проверяйте ошибки запросов по доменам.

Choose which sites use a proxy. Review matching rules and see request failures by domain.

Both short descriptions come from the packaged `extDesc` locales. Chrome reads
them from the manifest. Check both locales in the candidate when changing the
[manifest description](https://developer.chrome.com/docs/extensions/reference/manifest/description).

## Полное описание — русский

Выберите для сайта «Авто», «Через прокси» или «Напрямую». В Chrome можно задать правило для одного хоста или сразу для домена с поддоменами. Для режима «Через прокси» нужно настроить подключение. Если подходят несколько правил, проверьте, какое из них действует.

Если на странице нет изображения или видео, откройте «Ресурсы сайта» из панели расширения в обычной вкладке. Нажмите «Начать сбор», повторите действие в исходной вкладке, затем нажмите «Остановить и посмотреть». В таблице видны запросы и ошибки по доменам. Ошибка сама по себе не доказывает блокировку. Сохраните только нужные правила. Перед применением проверьте все сохранённые изменения.

Откройте «Настройки → Обзор». Если у вас нет своего прокси, выберите онлайн-источник Antizapret и оставьте для сайта «Авто». Когда сервис доступен и маршруты источника включены, RCB может использовать его прокси для сайтов из списка.

Для Anticensority запустите совместимую программу на компьютере, например Tor Browser. Antifilter предоставляет список без прокси. Для него настройте подключение и разрешите использовать его на сайтах из списка. Это может быть готовый прокси или работающая локальная программа. Если Antifilter недоступен или его список устарел, можно разрешить загрузку резервного списка Rulist с GitHub. Набор сайтов может отличаться.

Для одного сайта выберите «Выбирать сайты вручную», настройте подключение и примените настройки. Откройте вкладку сайта, нажмите RCB и выберите «Через прокси» → «Только этот хост» → «Применить».

Если Antizapret не загружается, можно импортировать доверенный PAC-файл. В этом случае нужен ваш прокси. В режиме «Авто» через него могут открываться и публичные сайты вне списка. Для исключений выберите «Напрямую».

Прокси видит, куда вы подключаетесь. Какую часть трафика он видит, зависит от протокола. Chrome может передать данные для входа подходящему прокси, если тот их запросит. При некоторых ошибках Chrome или PAC браузер может подключиться напрямую.

Руководство — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md
Помощь — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md
Приватность — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md

## Long description — English

Choose Auto, Proxy or Direct for a site in Chrome. Set a rule for a single host or a domain and its subdomains. Proxy mode requires a connection you configure. If several rules match, check which one applies.

If an image or video is missing, open Website resources from the panel in a regular tab. Select Start capture, repeat the action in the original tab, then select Stop and review. The table shows requests and failures by domain. A failed request alone doesn’t prove the site is blocked. Save only the rules you need. Review all saved changes before selecting Apply.

Open Settings → Overview. If you have no proxy of your own, select online Antizapret and leave the site in Auto. RCB can use Antizapret’s proxies for matching sites when the service is available and source routes are enabled.

For Anticensority, start a compatible local service such as Tor Browser. Antifilter supplies a list without proxies. Configure a connection and allow RCB to use it for the list. You can use a proxy server or an app that runs a proxy locally. If Antifilter is unavailable or its data is out of date, you can allow RCB to check Rulist on GitHub as a backup. The lists may cover different sites.

For a single site, select Choose sites yourself, configure a connection and apply the settings. Open the site tab, click RCB and choose Proxy → This host only → Apply.

If Antizapret won’t download, you can import a trusted PAC file. This mode requires your own proxy. Auto can also send public sites outside the list through it. Choose Direct for exceptions.

Your proxy can see where you connect and the traffic its protocol exposes. Chrome may send saved sign-in details to a matching proxy when it asks for them. Some Chrome or PAC errors can result in a direct connection.

Guide — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary
Help — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english
Privacy — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english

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
- Disclose PAC retrieval and evaluation by Chromium in the relevant dashboard
  field or the reviewer instructions if there is no separate field. Check
  proxy transport and PAC handling for the exact submitted package.
- Complete Limited Use/no-sale/purpose-restriction certifications only after
  the publisher has reviewed the exact submission. This draft is not consent
  to certify on the publisher's behalf.
- Publish and verify the approved privacy notice on main before entering its
  public URL. Use the repository homepage and issue forms above; no legacy store
  listing or upstream publisher URL is a substitute.

The [privacy dashboard guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy/)
and [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/)
require accurate permission/data disclosures, including locally handled data.
Check the live form before submission. The FAQ separately discusses servers
chosen by the user and programs on the same computer. Record the review
decision for the exact submitted package.

## Images and submission

The [artwork guide](../development/DESIGN.md#artwork-by-destination) explains
how to choose a visual. The following is the approved set for this item.
The message and composition may change with the task and audience. Confirm
current store specifications before replacing files.

| Slot | Current use | What to check when changed |
| --- | --- | --- |
| Store icon | One 128 × 128 product icon for both languages | Match the approved identity and check light and dark backgrounds. |
| Small promotional tile | Shared 440 × 280 image with the shield and «Прокси для отдельных сайтов» | At reduced size, can a Russian-speaking reader tell what the extension does? The same tile can appear in English results. Check signed-out search by item ID. |
| Marquee image | Shared 1400 × 560 illustration of two paths without text | Check the message, crop and saved thumbnail. Record actual carousel placement only if observed. |
| Localized screenshots | Five 1280 × 800 Chromium views in each language | Match each screen to the locale. Check the first image, order, readability and thumbnails in the affected set. Avoid mixing in a global set. |

The current sequence covers a per-site proxy, setup, overlapping rules,
saved versus active settings, and Website resources. A pending Proxy rule
does not predict the final route if a Direct rule still matches. Keep the
caption and pictured controls consistent.

Compare the proposed files with the [image requirements](https://developer.chrome.com/docs/webstore/images)
and [placement guidance](https://developer.chrome.com/docs/webstore/best-listing).
Use the [listing editor](https://developer.chrome.com/docs/webstore/cws-dashboard-listing/)
and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md#listing-only-changes).
A shared promotional tile and a localized gallery cover have different uses.
