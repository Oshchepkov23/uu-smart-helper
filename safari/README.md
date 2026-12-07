# Safari (iPhone, iPad, Mac)

Safari приймає лише розширення, загорнуті в застосунок Xcode. Потрібен Mac.

1. Встановіть Xcode з App Store.
2. У Терміналі, в папці проєкту:
   ```
   xcrun safari-web-extension-converter src --app-name "UU Smart Helper" --bundle-identifier ua.uu.smarthelper --swift
   ```
3. Xcode відкриє проєкт. Оберіть схему iOS або macOS → Run.
4. iPhone/iPad: Налаштування → Safari → Розширення → UU Smart Helper → увімкнути, доступ до vo.uu.edu.ua → «Дозволити».
5. Для встановлення без кабелю потрібен Apple Developer Program (TestFlight / App Store).

Orion Browser (iOS) встановлює Chrome/Firefox-розширення напряму: відкрийте в ньому сторінку розширення з Chrome Web Store або AMO.
