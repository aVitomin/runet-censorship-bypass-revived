# Установка, обновление и удаление

[English](#english-summary) · [Из магазина](#установить-из-магазина) · [Вручную для Chromium](#ручная-установка-chromium-zip) · [Вручную для Firefox](#ручная-установка-firefox-подписанный-xpi) · [Обновление](#обновить-расширение)

Версия **1.4.1** доступна в Firefox Add-ons и на GitHub. В Chrome Web Store пока доступна **1.4.0**: обновление Chromium 1.4.1 проходит проверку. Если расширение установлено из магазина, [обновите его без удаления](#обновить-расширение). Для ручной установки с GitHub доступны **Chromium ZIP 1.4.1** и **подписанный Firefox XPI 1.4.1**.

## Установить из магазина

| Браузер | Версия | Где установить |
| --- | --- | --- |
| Chrome, Brave и совместимые Chromium-браузеры | **1.4.0** | [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) |
| Firefox **140+** | **1.4.1** | [Firefox Add-ons](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) |

1. Откройте магазин в нужном браузере, нажмите кнопку установки и подтвердите разрешения.
2. Закрепите значок расширения на панели.
3. В Firefox откройте **Дополнения и темы → Расширения → Обход блокировок Рунета — Revived**
   и разрешите работу в приватных окнах. Это требуется для общей настройки
   прокси, в том числе в обычных окнах.
4. Настройте расширение по разделу [«Первый запуск»](#первый-запуск).

В Chrome для обычных вкладок можно оставить настройки доступа по умолчанию.
Чтобы открывать панель расширения в окне инкогнито, включите **Разрешить
использование в режиме инкогнито** в сведениях о расширении. Доступ к
файловым URL — отдельная настройка. Для сайтов и выбора PAC-файла через
кнопку импорта она не требуется.

Магазин — основной способ установки и получения следующих одобренных обновлений.
Если установка ограничена политикой организации, обратитесь к администратору.

## Требования

Минимальные версии по манифестам:
**Chromium 108+** и **Firefox 140+**, включая ESR на подходящей базе.
Ожидается работа в совместимых настольных браузерах с Manifest V3 и API прокси.
Версия движка Chromium важнее собственного номера Brave, Opera или другого
форка. Android, iOS, WebView и браузеры без нужных API в эту оценку не входят.
Каждая версия и каждый форк отдельно не проверялись;
[основания и фактические проверки](../development/BROWSER_COMPATIBILITY.md) указаны отдельно.

[Какие обновления проверены в Chrome и Firefox](../release/README.md#browser-checks).

## Ручная установка Chromium: ZIP

1. Скачайте [готовый ZIP 1.4.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.1/runet-censorship-bypass-chromium-1.4.1-091c3c6.zip).
   SHA-256 указан ниже и в [описании релиза](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.1).
2. Проверьте SHA-256 и полностью распакуйте ZIP в постоянную папку.
3. Откройте `chrome://extensions`, `brave://extensions` или `edge://extensions`.
4. Включите **Режим разработчика → Загрузить распакованное расширение**.
5. Выберите папку, в корне которой находится `manifest.json`, и закрепите значок.

Не перемещайте и не удаляйте эту папку: браузер продолжает читать её файлы.
Архивы **Source code** содержат исходники, а не готовое расширение.

В разделе Assets на GitHub скачайте файл, в названии которого есть `chromium` и расширение `.zip`.

Контрольная сумма SHA-256 для ZIP

```text
65ec8ef23afaee6cd45367282132ddbf60e53deab17c7f9530578e3e8b8e286e
```

В Windows проверьте ZIP командой ниже.

```powershell
Get-FileHash .\runet-censorship-bypass-chromium-1.4.1-091c3c6.zip -Algorithm SHA256
```

Если сумма отличается, не устанавливайте файл.

## Ручная установка Firefox: подписанный XPI

1. Скачайте [подписанный Firefox XPI 1.4.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.1/runet-censorship-bypass-firefox-1.4.1-signed.xpi).
   SHA-256 указан ниже и в [описании релиза](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.1).
2. Проверьте SHA-256. В Firefox откройте **Дополнения и темы → шестерёнка →
   Установить дополнение из файла**, выберите XPI и подтвердите установку.
3. Разрешите расширению работу в приватных окнах и закрепите значок.

В Firefox Add-ons доступен тот же файл с подписью Mozilla.

Контрольная сумма SHA-256 для XPI

```text
6c0b85256a51048f7e25889ae1702bc4dfe0303d62a3fd8fd700816f2d1048d9
```

В Windows выполните `Get-FileHash` с именем XPI и сравните результат с суммой выше. Для обычной установки используйте подписанный пакет.

## Первый запуск

Нажмите значок расширения и откройте **Настройки → Обзор**. Пока вы выбираете
источник, маршрутизация выключена. Дальнейшие шаги зависят от браузера.
Откройте инструкцию для [Chromium](GUIDE.md#chromium) или [Firefox](GUIDE.md#firefox).

После применения настроек откройте или перезагрузите нужный сайт.
Проверьте имя сайта, режим и состояние маршрутизации в панели расширения.

## Обновить расширение

### Установка из магазина

Браузер получает новые одобренные версии через обновление расширений, если
автообновления разрешены. Удалять расширение или устанавливать вторую копию не нужно.
В Chrome откройте карточку расширения на странице `chrome://extensions`.
В Firefox откройте `about:addons` и выберите расширение. Проверьте версию,
настройки и состояние маршрутизации.

Для ручного обновления Firefox установите [подписанный XPI](#ручная-установка-firefox-подписанный-xpi) поверх текущей версии в том же профиле. Удалять расширение не нужно. После перезапуска проверьте версию и сохранённые изменения.

### Правила Chromium после обновления

Если маршрутизация включена, браузер может использовать ранее применённые правила до следующего успешного обновления источника или применения настроек. Чтобы сразу перестроить правила, проверьте все сохранённые изменения и нажмите **Применить**. Если хотите оставить маршрутизацию выключенной, пропустите этот шаг.

### Chromium: сохранить ту же установку

Для расширения, загруженного из распакованного ZIP:

1. Выключите маршрутизацию перед заменой файлов.
2. Скачайте новый ZIP из [Releases](https://github.com/aVitomin/runet-censorship-bypass-revived/releases)
   и проверьте SHA-256.
3. Полностью замените файлы в **той же постоянной папке**. Не смешивайте разные версии.
4. На странице расширений нажмите **Перезагрузить** у существующей карточки.
   После замены файлов выполните этот шаг, даже если вы перезапустили браузер.
5. Сверьте номер версии в карточке с номером скачанного выпуска. Откройте настройки и
   проверьте сохранённые изменения. Чтобы возобновить маршрутизацию, нажмите **Применить**.

Распакованная версия не получает обновления из магазина. Если сменить папку
или установить расширение из магазина, браузер может создать отдельную
установку со своим хранилищем. [Перенесите настройки](GUIDE.md#перенести-настройки-или-обратиться-за-помощью).
Отключите прежнюю установку, прежде чем применять настройки в новой.

## Обновить данные или удалить расширение

[Обновление данных маршрутизации](GUIDE.md#обновить-данные-маршрутизации)
в панели или в разделе **Обслуживание** не меняет версию расширения.
Сохранённые изменения по-прежнему нужно применить отдельно.

Для удаления сначала выключите маршрутизацию, затем удалите расширение на
странице расширений браузера. После удаления распакованной Chromium-установки
можно удалить её постоянную папку.

## English summary

[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) offers **RCB 1.4.1**. The [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) still offers **1.4.0** while the Chromium 1.4.1 update is in review. In Firefox, you need **version 140 or later** and must allow RCB
to run in private windows so it can control browser-wide proxy settings.

If automatic updates are enabled, your browser updates the store version without a reinstall.
In Chrome, open `chrome://extensions` and select **Details** on the
extension card. In Firefox, select the extension in `about:addons`. Check the version,
your settings and the routing status.

In Chrome, default access works for ordinary tabs. Turn on **Allow in Incognito**
to open the extension panel in a private window. File URL access is separate.
You can leave it off when browsing websites or choosing a PAC file through the importer.

The [manual Chromium ZIP 1.4.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.1/runet-censorship-bypass-chromium-1.4.1-091c3c6.zip) and [Mozilla-signed Firefox XPI 1.4.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.1/runet-censorship-bypass-firefox-1.4.1-signed.xpi) are available on GitHub. The manifests target desktop **Chromium 108+** and **Firefox 140+**,
including ESR releases on a compatible base. These are API-based compatibility
estimates, not test results for every version or fork. Required MV3 and proxy
extension APIs must be available; mobile browsers and WebView are outside this scope.

For manual installation, compare the SHA-256 with the published
[ZIP](#ручная-установка-chromium-zip) or [XPI](#ручная-установка-firefox-подписанный-xpi) checksum.
For Chromium, extract the ZIP to a permanent folder. Open your browser's
extensions page, turn on **Developer mode**, select **Load unpacked** and
choose the folder containing `manifest.json`. For Firefox, open **Add-ons
and themes**, use the gear menu to select **Install Add-on From File** and
choose the signed XPI. Allow private-window access and pin the icon.

To update Firefox manually, install the signed XPI in the same profile without removing the extension. Restart Firefox and check the version and your saved changes.

To update an unpacked Chromium installation, turn off routing and verify the
new ZIP against the release checksum. Replace all files in the same folder.
On the extensions page, select **Reload** on the existing card, even if you
have restarted the browser. Check the version and review your saved changes. Select **Apply** to resume routing.

If routing stays on during a Chromium update, the browser can keep using the previous rules until the source refreshes successfully or you apply settings. To rebuild the rules immediately, review all saved changes and select **Apply**. Skip this step if you want to keep routing off.

Moving to a new folder or switching to a store installation can create a
separate installation. [Transfer your settings](GUIDE.md#transfer-settings-or-get-help)
and disable the old installation before applying settings in the new one.

On first use, open **Settings → Overview** from the extension icon. Choose
a source using the instructions for [Chromium](GUIDE.md#chromium-1) or
[Firefox](GUIDE.md#firefox-1). Apply the settings, reload a site covered by
a rule and check its hostname and active mode in the popup.

To uninstall, turn routing off and remove the extension from your browser’s
extensions page. After removing an unpacked installation, you can delete
its dedicated extension folder.
