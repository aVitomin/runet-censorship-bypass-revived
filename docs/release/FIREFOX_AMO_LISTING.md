# Firefox Add-ons listing copy

Use the [current channel record](../release-current.json) for published versions and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md) for verification. The text below is prepared for the next listing edit.

## Listing fields

Keep the existing AMO entry, Gecko ID and public URL. Verify both localized descriptions, the shared gallery and its translated captions in the dashboard.

- **Title:** Runet Censorship Bypass — Revived
- **Summary:** Choose which sites Firefox opens through a proxy. Use automatic lists or your own rules and connections.
- **Category:** Other. One category is sufficient; no security-benefit category
  or keyword is needed to describe routing control.
- **Keywords/tags:** no tags were selected: the live form's fixed choices did
  not include suitable routing/proxy terms. Do not substitute misleading tags.
- **Homepage:** [repository](https://github.com/aVitomin/runet-censorship-bypass-revived).
- **Support URL:** [Russian](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md) and [English](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english).
- **Hosted privacy policy:** use the full approved [privacy notice](PRIVACY.md) for AMO’s policy text. Verify the rendered policy page separately from the privacy link in the description.
- **Russian title:** Обход блокировок Рунета — Revived.
- **Russian summary:** Выбирайте, какие сайты Firefox открывает через прокси. Используйте готовые списки или свои правила и подключения.
- **Screenshots:** use a shared gallery with localized captions. Link to the
  [Russian](../assets/releases/1.1.1/README.md) and [English](../assets/releases/1.1.1/README.md#english)
  captures from the corresponding description.

The summary is deliberately below Mozilla's 250-character limit. The
[AMO listing guidance](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/)
also recommends natural keywords and choosing only relevant categories.
Confirm the [Other category](https://addons.mozilla.org/en-US/firefox/extensions/category/other/)
in the live submission form.

## Description — English

Choose which sites use a proxy in Firefox. Set rules for one host or a domain
and its subdomains. Select Auto, Proxy or Direct in the site panel. Save changes,
then apply them.

Allow the extension in private windows so it can manage Firefox's shared proxy
settings. Open Settings, then Overview. Antizapret and Antifilter need your own
proxy. For Antizapret, download the rules or import a compatible PAC. In Auto,
your proxy can serve public domains outside the list. Use Direct for exceptions.
Anticensority proxy routes use a compatible local service such as Tor.

The proxy receives the destination and the traffic its protocol exposes.
Firefox can send configured proxy credentials when that proxy requests them.
The configured DNS resolver can receive a hostname when Antizapret needs an
IP address. There is no developer telemetry.

[Guide](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary) ·
[Help](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english) ·
[Privacy](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english) ·
[Screenshots](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/assets/releases/1.1.1/README.md#english)

## Полное описание — русский

Выбирайте, какие сайты Firefox открывает через прокси. Добавляйте правила для
отдельного хоста или домена с поддоменами. Выберите «Авто», «Через прокси» или
«Напрямую» в панели сайта. Сохраните изменения и примените их.

Разрешите работу в приватных окнах. Это нужно для общей настройки прокси Firefox.
Откройте «Настройки → Обзор». Для Antizapret и Antifilter нужен свой прокси.
Для Antizapret загрузите правила или импортируйте совместимый PAC. В режиме
«Авто» публичные сайты вне списка тоже могут идти через ваш прокси. Для
исключений добавьте правило «Напрямую». Прокси-маршруты Anticensority используют
совместимую локальную службу, например Tor.

Прокси видит адрес назначения и доступную его протоколу часть трафика.
При авторизации Firefox может передать этому прокси настроенные учётные данные.
Когда Antizapret нужен IP-адрес, настроенный DNS-резолвер может получить имя сайта.
Телеметрии разработчика нет.

[Руководство](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md) ·
[Помощь](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md) ·
[Приватность](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md) ·
[Снимки интерфейса на русском](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/assets/releases/1.1.1/README.md)

## Reviewer materials

Use the [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md),
[permissions inventory](PERMISSIONS_AND_PRIVACY.md) and [submission checklist](STORE_PUBLICATION_CHECKLIST.md).
Match the reviewer source archive and screenshots to the candidate being submitted.
