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
- **Screenshots:** AMO displays one shared gallery and translates its captions. Link to the
  [Russian](../assets/releases/1.2.0/README.md) and [English](../assets/releases/1.2.0/README.md#english)
  captures from the corresponding description.

The summary is deliberately below Mozilla's 250-character limit. The
[AMO listing guidance](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/)
also recommends natural keywords and choosing only relevant categories.
Confirm the [Other category](https://addons.mozilla.org/en-US/firefox/extensions/category/other/)
in the live submission form.

## Description — English

Choose which sites Firefox opens through a proxy. Set a rule for one site or a domain and its subdomains. Open the extension panel to see the current mode and switch between Auto, Proxy and Direct. Use Save and then Apply to turn on your changes.

For first-time setup, allow the extension in private windows so it can manage Firefox’s shared proxy settings. In Settings → Overview, pick a source. You’ll need your own proxy for Antizapret or Antifilter. To use Antizapret, download the rules or import a compatible PAC file. Auto can also send public sites outside the list through your proxy. Set those sites to Direct if you want to open them without the extension’s proxy. The built-in Anticensority rules can use a compatible local proxy such as Tor.

Your proxy can see where you connect and the traffic its protocol exposes. Firefox may send saved sign-in details to the configured proxy when it asks for them. If Antizapret needs an IP address, the configured DNS resolver may receive the site name. Revived sends no telemetry to its developer.

Guide — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary
Help — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english
Privacy — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english
Firefox screenshots in English — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/assets/releases/1.2.0/README.md#english


## Полное описание — русский

Решайте, какие сайты Firefox будет открывать через прокси. Задайте правило для одного сайта или сразу для домена со всеми поддоменами. В панели расширения видно, какой режим выбран. Там же его можно переключить на «Авто», «Через прокси» или «Напрямую». Чтобы новое правило заработало, сохраните его и нажмите «Применить».

При первом запуске разрешите расширению работу в приватных окнах. Так Firefox даст ему доступ к общей настройке прокси. Затем выберите источник в разделе «Настройки → Обзор». Для Антизапрета и Antifilter понадобится свой прокси. Правила Антизапрета можно загрузить или импортировать из совместимого PAC-файла. В режиме «Авто» через ваш прокси могут открываться и сайты вне списка. Чтобы открыть такой сайт напрямую, выберите «Напрямую». Встроенные правила Anticensority могут использовать совместимый локальный прокси, например Tor.

Прокси видит, куда вы подключаетесь. Какую часть трафика он видит, зависит от протокола. Firefox может передать настроенному прокси данные для входа, если тот их запросит. Когда Антизапрету нужен IP-адрес, настроенный DNS-сервер может получить имя сайта. Revived не отправляет разработчику телеметрию.

Руководство — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md
Помощь — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md
Приватность — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md
Снимки Firefox на русском — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/assets/releases/1.2.0/README.md


## Reviewer materials

Use the [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md),
[permissions inventory](PERMISSIONS_AND_PRIVACY.md) and [submission checklist](STORE_PUBLICATION_CHECKLIST.md).
Match the reviewer source archive and screenshots to the candidate being submitted.
