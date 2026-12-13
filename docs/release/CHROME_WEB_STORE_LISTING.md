# Chrome Web Store listing copy

Use the [current channel record](../release-current.json) for published versions and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md) for verification.

## Version and listing check — 2026-12-13 UTC

[Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph)
and the public update service served 1.2.1. Version 1.3.0 was submitted for
automatic publication after review. The submitted listing includes both
descriptions, five localized screenshots per language, a common icon and
two shared promotional images. Verify public delivery and the live listing
after approval.

## Published name

- **English:** Runet Censorship Bypass — Revived.
- **Russian:** Обход блокировок Рунета — Revived.
- Chrome reads the full localized name from the manifest. Use **RCB** for the
  short name in the panel and *Revived* as the edition label.
- Keep the existing extension ID and store URL. Verify the links to the
  [guide](../user/GUIDE.md), [support](../../SUPPORT.md) and [privacy notice](PRIVACY.md).

## Short description

Choose which sites use a proxy. Review matching rules and see request failures by domain.

Russian: Выберите, какие сайты открывать через прокси. Сравнивайте правила и проверяйте ошибки запросов по доменам.

Both short descriptions come from the packaged `extDesc` locales. Chrome reads
them from the manifest. Check both locales in the candidate when changing the
[manifest description](https://developer.chrome.com/docs/extensions/reference/manifest/description).

## Long description — English

Choose Auto, Proxy or Direct for a site in Chrome. Set a rule for a single host or a domain and its subdomains. Proxy mode requires a connection you configure. If several rules match, check which one applies.

If an image or video is missing, open Website resources from the panel in a regular tab. Select Start capture, repeat the action in the original tab, then select Stop and review. The table shows requests and failures by domain. A failed request alone doesn’t prove the site is blocked. Save only the rules you need. Review all saved changes before selecting Apply.

For first-time setup, open Settings → Overview and pick a source. Online Antizapret can use the provider’s proxies. If the rules won’t download, choose Antizapret (local file), import a PAC file you trust and set up your own proxy. Antifilter also needs your own proxy. If you want to set every rule yourself, choose Only my rules and connections.

Your proxy can see where you connect and the traffic its protocol exposes. Chrome may send saved sign-in details to a matching proxy when it asks for them. Some Chrome or PAC errors can result in a direct connection.

Guide — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary
Help — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english
Privacy — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english


## Полное описание — русский

Выберите для сайта «Авто», «Через прокси» или «Напрямую». В Chrome можно задать правило для одного хоста или сразу для домена с поддоменами. Для режима «Через прокси» нужно настроить подключение. Если подходят несколько правил, проверьте, какое из них действует.

Если на странице нет изображения или видео, откройте «Ресурсы сайта» из панели расширения в обычной вкладке. Нажмите «Начать сбор», повторите действие в исходной вкладке, затем нажмите «Остановить и посмотреть». В таблице видны запросы и ошибки по доменам. Ошибка сама по себе не доказывает блокировку. Сохраните только нужные правила. Перед применением проверьте все сохранённые изменения.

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

Use the [1.3.0 interface](../assets/releases/1.3.0/README.md#english) to check the language and controls in each candidate screenshot. Place the localized expansion below **RCB** and the smaller *Revived* label. Match screenshots to the listing language.

Chrome shares the 440×280 and 1400×560 promotional images across languages. Use the shield-only pair for a shared audience. Keep the localized variants for language-specific materials. Confirm the [image guidance](https://developer.chrome.com/docs/webstore/images) before upload. See the
[Chrome Web Store listing guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-listing/)
and [submission checklist](STORE_PUBLICATION_CHECKLIST.md). Historical images
and their provenance are in the [1.2.0 gallery](../assets/releases/1.2.0/README.md#english).
