# Установка, обновление и удаление

[English](#english-summary) · [Из магазина](#установить-из-магазина) · [Вручную для Chromium](#ручная-установка-chromium-zip) · [Вручную для Firefox](#ручная-установка-firefox-подписанный-xpi) · [Обновление](#обновить-расширение)

На 13 декабря 2026 года (UTC) Chrome Web Store проверяет версию 1.3.0. Если у вас установлена версия из магазина, дождитесь её обновления. Для ручной установки с GitHub доступны **Chromium ZIP 1.3.0** и **подписанный Firefox XPI 1.3.0**.

## Установить из магазина

| Браузер | Версия | Где установить |
| --- | --- | --- |
| Chrome, Brave и совместимые Chromium-браузеры | **1.2.1** | [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) |
| Firefox **140+** | **1.3.0** | [Firefox Add-ons](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) |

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

Сценарии обновления в Chrome и Firefox приведены в [таблице проверок](../development/BROWSER_COMPATIBILITY.md#recorded-browser-qa).

## Ручная установка Chromium: ZIP

1. Скачайте [готовый ZIP 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip).
   SHA-256 указан ниже и в [описании релиза](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0).
2. Проверьте SHA-256 и полностью распакуйте ZIP в постоянную папку.
3. Откройте `chrome://extensions`, `brave://extensions` или `edge://extensions`.
4. Включите **Режим разработчика → Загрузить распакованное расширение**.
5. Выберите папку, в корне которой находится `manifest.json`, и закрепите значок.

Не перемещайте и не удаляйте эту папку: браузер продолжает читать её файлы.
Архивы **Source code** содержат исходники, а не готовое расширение.

В разделе Assets на GitHub скачайте файл, в названии которого есть `chromium` и расширение `.zip`.

Контрольная сумма SHA-256 для ZIP

```text
ab31733fd3b7fa74e4baf727b52c01e6fdcc464affadd352e692f3368e2f00f7
```

В Windows проверьте ZIP командой ниже.

```powershell
Get-FileHash .\runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip -Algorithm SHA256
```

Если сумма отличается, не устанавливайте файл.

## Ручная установка Firefox: подписанный XPI

1. Скачайте [подписанный Firefox XPI 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-firefox-1.3.0-signed.xpi).
   SHA-256 указан ниже и в [описании релиза](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0).
2. Проверьте SHA-256. В Firefox откройте **Дополнения и темы → шестерёнка →
   Установить дополнение из файла**, выберите XPI и подтвердите установку.
3. Разрешите расширению работу в приватных окнах и закрепите значок.

В Firefox Add-ons доступен тот же файл с подписью Mozilla.

Контрольная сумма SHA-256 для XPI

```text
ae0da21aa02c1fc63c462144bdb9658f1c2853ef3777b53699ed26f255754ac6
```

В Windows выполните `Get-FileHash` с именем XPI и сравните результат с суммой выше. Для обычной установки используйте подписанный пакет.

## Первый запуск

1. Нажмите значок расширения и откройте **Настройки → Обзор**. При первой установке
   мастер поможет выбрать источник. Пока вы настраиваете расширение, маршрутизация выключена.
2. Если выбрали **Antizapret**, дальнейшие действия зависят от браузера.
   - **Chromium.** Онлайн-источник может использовать прокси провайдера. Для файла
     откройте **Источник правил → Антизапрет (локальный файл) → Импортировать доверенный PAC-файл Антизапрета**.
     Выберите сохранённый PAC и включите свой прокси.
   - **Firefox.** В разделе **Источник правил** выберите **Antizapret** и нажмите
     **Загрузить правила Antizapret**. Если загрузка недоступна, выберите
     **Импортировать PAC-файл**. Для обоих вариантов включите свой прокси и
     параметр **Использовать прокси провайдера**. В режиме **Авто** этот прокси
     используется и для публичных доменов вне списка. Чтобы открывать сайт без
     прокси расширения, добавьте для него правило **Напрямую**.
3. Сохраните настройки, затем нажмите **Применить**. Откройте или перезагрузите
   подходящий под правило сайт. Нажмите значок расширения и проверьте имя
   сайта, выбранный режим и состояние маршрутизации.

Режим **Только мои правила и подключения** не требует автоматической базы.
Для режима **Через прокси** нужно подходящее настроенное подключение.
Расширение не предоставляет VPN или прокси-сервер и не запускает локальные службы.

Требования других источников и настройка своих правил описаны в шагах для
[Chromium](GUIDE.md#chromium) и [Firefox](GUIDE.md#firefox).

## Обновить расширение

### Установка из магазина

Браузер получает новые одобренные версии через обновление расширений, если
автообновления разрешены. После обновления проверьте версию, настройки и состояние
маршрутизации.

Для ручного обновления Firefox с 1.2.1 до 1.3.0 установите [подписанный XPI](#ручная-установка-firefox-подписанный-xpi) поверх текущей версии в том же профиле. Удалять расширение не нужно. После перезапуска проверьте версию и сохранённые изменения.

### После обновления Chromium до 1.3.0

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

ZIP не обновляется через магазин. Другая папка или переход с распакованной
Chromium-версии на магазинную могут создать отдельную установку с собственным
хранилищем. Для переноса используйте экспорт и импорт настроек.
Имена пользователей, пароли и URL пользовательского источника нужно ввести заново. Выключите прежнюю
установку перед применением новой, чтобы они не конкурировали за управление прокси.
Не рассчитывайте на автоматический перенос данных между установками.

## Обновить данные или удалить расширение

Обновление данных маршрутизации из панели расширения или **Обслуживания**
не устанавливает новую версию расширения. Оно сохраняет применённые настройки
и не включает выключенную маршрутизацию:
[подробнее](GUIDE.md#обновить-данные-маршрутизации).

Для удаления сначала выключите маршрутизацию, затем удалите расширение на
странице расширений браузера. После удаления распакованной Chromium-установки
можно удалить её постоянную папку.

Для старого **Firefox 0.0.4.0** сохранено [отдельное руководство](USER_GUIDE.md).
В нём другой интерфейс и отключено удалённое обновление базы.

## English summary

Install **Chromium 1.2.1** from [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) or **Firefox 1.3.0** from
[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/). Firefox requires **140+** and private-window
permission for browser-wide proxy control. On December 13, 2026 (UTC), Chrome Web Store was reviewing 1.3.0. Store installations receive approved
updates through the browser when automatic updates are enabled.

In Chrome, default access works for ordinary tabs. Turn on **Allow in Incognito**
to open the extension panel in a private window. File URL access is separate.
You can leave it off when browsing websites or choosing a PAC file through the importer.

The [manual Chromium ZIP 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip) and [Mozilla-signed Firefox XPI 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-firefox-1.3.0-signed.xpi) are available on GitHub. The manifests target desktop **Chromium 108+** and **Firefox 140+**,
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

To upgrade Firefox 1.2.1 manually, install the signed 1.3.0 XPI in the same profile without removing the extension. Restart Firefox and check the version and your saved changes.

To update an unpacked Chromium installation, turn off routing and verify the
new ZIP against the release checksum. Replace all files in the same folder.
On the extensions page, select **Reload** on the existing card, even if you
have restarted the browser. Check the version and review your saved changes. Select **Apply** to resume routing.

If routing stays on during the update to Chromium 1.3.0, the browser can keep using the previous rules until the source refreshes successfully or you apply settings. To rebuild the rules immediately, review all saved changes and select **Apply**. Skip this step if you want to keep routing off.

Switching from an unpacked copy to a store installation may require a settings transfer. Exported
settings omit usernames, passwords and custom-source URLs. Enter them again after import. Disable the old installation
before applying the new one.

On first install, open the extension panel and select **Settings → Overview**.
If you choose **Antizapret**:

- **Chromium.** The online source can use the provider’s proxies. To use a saved
  PAC, open **Routing source → Antizapret (local file) → Import a trusted Antizapret PAC file**.
  Choose the file and enable your own proxy.
- **Firefox.** Under **Routing source**, choose **Antizapret** and select
  **Download Antizapret rules**. If the download fails, select **Import PAC file**.
  For either option, enable your own proxy and turn on **Use provider proxies**.
  In **Auto**, public domains outside the list also use that proxy. Add a
  **Direct** rule for any site you want to open without the extension’s proxy.

Save your settings and select **Apply**. Reload a site covered by a rule,
check its hostname and mode in the popup and confirm it loads. For other sources
or your own site rules, see the setup for [Chromium](GUIDE.md#chromium-1) or
[Firefox](GUIDE.md#firefox-1).
