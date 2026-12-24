// Version log shown in Settings → What's new. Add an entry here (newest first) with every update,
// and bump the number in version.js to match.
export const CHANGELOG = [
  {
    version: '5.2', date: '2026-12-23',
    items: [
      'Paste cooked meal: cook something in By Heart, tap Send to Tally there, then tap this button in Foods or at the end of the Log screen. The meal is saved with its real numbers, and every portion after that is one tap. Cooking it again updates the food and leaves past days alone.',
      'Updating Tally no longer clears the offline files of other apps at the same address.',
    ],
  },
  {
    version: '5.1', date: '2026-12-21',
    items: [
      'Dine out is now the first button when you log. It opens on the orders you’ve had before and the places you go: tap + to log one again, with no lookup and no AI cost. Open an order to leave something off or change a portion first.',
      'A shorter Log screen: the five things you’re most likely having, with everything else under Show all. No more seeing the same foods several times over.',
      'Restaurant orders you have often now show up in your suggestions on Today and in Counter mode.',
      'Every color theme retouched in light and dark. Going over target is easy to see in all of them, light mode has more depth, Graphite celebrates in gold, and On track is always green.',
      'In Blue and Purple, protein has a new color that’s easier to tell from calories, including if you’re color-blind.',
      'Fixed: the latest weight no longer sits on top of the trend line.',
    ],
  },
  {
    version: '5.0', date: '2026-12-21',
    items: [
      'A new Today. Two rings, calories outside and protein inside, with what’s left in big numbers. One button that already knows which meal you’re on, and your usual foods one tap away. Earlier meals fold to a single line; tap to open.',
      'Counter mode, for an unfolded iPhone Duo or iPad: prop it up in the kitchen for a ring you can read across the room and big one-tap buttons. The screen stays on while you cook. Tap Counter next to Today.',
      'Try before you log: on an unfolded screen, open a food and your rings show where it would take you. Change the amount and watch them move.',
      'Progress starts with your finish date: a realistic range, how your pace compares with your plan, and the next milestone on the way. No weigh-ins? It estimates from your food log.',
      'A calmer weekly check-in: your new calories first, the reason in a sentence, and the details below if you want them.',
      'Your own USDA key in four steps, in Settings → Food data. Paste it and Tally checks it for you.',
      'Faster logging: your usual combinations and saved meals in one list, half and double portions in a tap, and moving a food to another meal is a single tap.',
      'Your trend weight now keeps up with you. It used to run about nine days behind, so your trend and finish date may shift a little, once. Your weigh-ins and logged days haven’t changed.',
      'Fixed: tapping a hint in Goal & profile could change your answer; editing an old entry could change its calories; undoing a spoken saved meal missed some items; and a busy food database could look like “not found”.',
      'Easier to use: bigger touch targets, Save stays above the keyboard, clearer VoiceOver, and goals that stop at a healthy weight.',
    ],
  },
  {
    version: '4.1', date: '2026-12-04',
    items: [
      'Made for iPhone Duo. Folded, Tally is the phone app you know. Unfold it and the same screen grows to fill the space: a bigger ring, roomier lists and wider sheets. Folding and unfolding happen instantly, without reloading, and anything you were typing stays put.',
      'Unfolded and turned sideways, the tabs move to a rail on the left, Today shows your day and your meals side by side, and Progress lays its cards out in two columns.',
      'Half-open like a book, the day stays on the left half while meals, the tab bar and anything you open appear on the right, so nothing sits across the fold. Half-open like a laptop, sheets open in the top half, above the keyboard. (Safari reports the fold only with its foldable-screen preview setting on; without it, Tally uses the unfolded layouts.)',
      'Keep upright now applies only to a phone-size screen held sideways (like the folded iPhone Duo), so the unfolded screen and side-by-side windows rotate normally.',
      'Also better on iPad and in side-by-side windows, and the screen edges keep clear of rounded corners and the camera when sideways.',
    ],
  },
  {
    version: '4.0.1', date: '2026-12-02',
    items: ['Brighter, more vivid theme colors in dark mode, still checked for readability.'],
  },
  {
    version: '4.0', date: '2026-11-28',
    items: [
      'A new look: a floating glass tab bar, new icons, rounded numbers that roll when they change, a calorie ring that draws itself (and laps into "over"), and food tiles tinted by food group.',
      'Today is easier to move around: tap any day in the week strip, and log from the bar right under your ring (search, voice or photo).',
      'The Plate: everything you add in one go collects at the bottom with a running total, whether you tap + or open a food. Done closes it.',
      'A new Foods tab for your recent foods, saved meals and the foods you created. Hide, edit or delete them; past days never change.',
      'Never lose your work: a stray swipe no longer closes anything on iPhone. If a sheet with unsaved work closes, Reopen brings it back exactly as it was, AI results wait in a Resume pill, and the same AI request within a week is reused for free.',
      'When you eat: every food now has an eaten-at time (set automatically, tap to change). Progress shows your eating window, calories by time of day, typical meal times, and how your evenings relate to your totals.',
      'A smarter weekly check-in: mark days complete, partial or fasted so forgotten meals can’t skew your targets. The burn estimate ignores odd weigh-ins and first-week water loss, shows how it was worked out, and can be run early.',
      'Plateaus are spotted honestly: a flat trend gets options (a small trim, a maintenance break, or a careful logging week) instead of a hopeful goal date. Calories ease off as you near your goal.',
      'New Progress charts: weight, calories and protein over 7, 30 or 90 days. Press and hold to read any day.',
      'Insights that change: more than 50 kinds of cards about protein, calories, weight, timing, foods and habits, rotated so they stay fresh.',
      'One gentle in-app nudge at a time (check-in ready, finish yesterday, weigh-in, backup), easy to dismiss.',
      'A new first-run setup: one question per screen with a live goal-date preview and a plan reveal. Your answers are kept if the app reloads.',
    ],
  },
  {
    version: '3.2.1', date: '2026-11-28',
    items: ['Removed the “set higher because you lift” line under Protein on Today. The explanation is still in Settings → Daily targets.'],
  },
  {
    version: '3.2', date: '2026-11-27',
    items: [
      'Food icons: every food now has a small picture, matched from its name, on Today, in search and on the food screen.',
      'Cleaner names: “Oatmeal, cooked with water” reads as Oatmeal, with “cooked with water” underneath.',
      'A calmer Today: meals sit together in one card, each showing its protein. For lifters it’s highlighted once a meal reaches about 0.4 g per kg of goal weight, the amount that spreads protein well. Reminders show one at a time, and the weight and drink chips share a row.',
      'Faster logging: Add suggests what you usually have at the meal you picked, and tapping + on several foods in a row adds them all, with a running total and a Done button. Searching clears after each add so you can type the next one.',
      'Long-press the Tally icon on Android for Scan, Search or Quick add.',
      'Sheets slide away when closed, and tabs fade in.',
      'Undo after Quick add and “Same as yesterday?”.',
      'Salmon, trout and eggs no longer get “fat-heavy” notes: their fat is mostly the healthy kind and they’re packed with protein.',
      'Fixes: a quick double tap can’t log something twice; after erasing data, the close button works on the first tap; past days show that day’s weight trend; “Last 7 days” on Progress only shows with a recent weigh-in; celebration messages stay readable when your phone reduces motion; bigger tap targets throughout.',
    ],
  },
  {
    version: '3.1', date: '2026-11-27',
    items: [
      'Zero-sugar drinks now count. Diet and zero-sugar sodas (Coke Zero, Diet Coke and friends), sugar-free energy and sports drinks have a daily limit: 2 cans unless you change it in Settings → Preferences. Today shows where you stand, like “2 of 2”.',
      'Logging one tells you the count. At your limit it says that’s the last one, and over it you get a short reason to switch, like sparkling water for the same fizz.',
      'Caffeine tracking: Coke Zero 34 mg, Diet Coke 46 mg, plus coffee and tea. Today’s nutrient panel shows caffeine against the 400 mg daily guideline, and a caffeinated drink late in the day gets a sleep reminder.',
      'Tap the drink count to see why a limit makes sense even at zero calories (caffeine and sleep, teeth, cravings, the WHO’s advice), with sources.',
      'Your week flags weeks with several days over the drink limit, and the log you share with your AI includes drinks and caffeine.',
    ],
  },
  {
    version: '3.0', date: '2026-10-20',
    items: [
      'Choose your AI: Claude, ChatGPT, Gemini or Grok, with your own API key. Tally uses only the one you pick, and every feature works the same on each. Switch any time in Settings → AI assistant. Your Claude key carried over automatically.',
      'Fix an AI-logged meal: tap it to say how much you ate, untick or resize items, or describe what was different (“Coke Zero instead”, “half the fries”) and recalculate.',
      'Snap a nutrition label and your AI fills in the numbers for you. Offered when a barcode isn’t found, and in Create.',
      'Fill the gap: from 2 pm, if protein is still short, Today suggests one or two quick combos from foods you actually eat. One tap adds them.',
      'Duplicate an entry or copy it to today from its edit screen.',
      'Eight color themes plus Light, Dark or System mode (Settings → Appearance). Every color is checked for readability in both modes.',
      'Settings is now a short menu: Goal & profile, AI assistant, Food data, Appearance, Preferences and Your data.',
      'Stays upright: the iPhone Home Screen app no longer flips sideways when you tilt the phone while scanning. You can turn this off in Preferences.',
      'A soft tick and a green flash the moment a barcode scans.',
      'A gentle monthly reminder to back up, and your last backup date in Settings → Your data.',
      'Hints and macro labels are easier to read in light mode.',
    ],
  },
  {
    version: '2.6', date: '2026-10-16',
    items: [
      'Opening Tally in a browser now shows how to add it to your Home Screen (the recommended way to use it, and the way your data stays safe), with steps for iPhone and Android. Find it again under Settings → Add to Home Screen.',
    ],
  },
  {
    version: '2.5', date: '2026-10-15',
    items: [
      'Weigh-ins are optional: they no longer count toward the consistency score, which is now logging (40), protein (35) and calories on target (25).',
      'Each day in the Your week strip shows its calorie total at a glance.',
    ],
  },
  {
    version: '2.4', date: '2026-10-15',
    items: [
      'Your week, at the top of Progress: a consistency score (0–100) built from logging, protein, calories on target and weigh-ins, compared with the 7 days before.',
      'A 7-day strip showing each day’s calories against target, protein hits and weigh-ins at a glance. Tap a day to open it.',
      'Weekly averages, trend weight and patterns now live in the same card, which replaces the old Calories and This week cards. Use the arrows to look back at earlier weeks.',
      'The score explains itself: tap it to see how each habit earned its points, plus the easiest gain for next week.',
    ],
  },
  {
    version: '2.3', date: '2026-10-14',
    items: [
      'Voice logging: tap the mic in Search and say what you ate, e.g. “two eggs and a black coffee”.',
      'Celebrations when you reach your protein or fiber goal, and a quick sparkle for protein-packed foods. Holidays get their own themes. Toggle in Settings → Preferences.',
      'This version log: Settings → What’s new, plus a heads-up after each update.',
    ],
  },
  {
    version: '2.2', date: '2026-10-13',
    items: [
      'Lifting question moved to the first setup screen; existing profiles are asked once on Today.',
      'Fiber, sugars, added sugars, saturated fat and sodium panel on Today, with daily goals and limits.',
      'Version number moved to the bottom of Settings.',
    ],
  },
  {
    version: '2.1', date: '2026-10-13',
    items: ['Version number and a Check for updates button.'],
  },
  {
    version: '2.0', date: '2026-10-13',
    items: [
      'Fixed scanning Coca-Cola cans and other short (UPC-E) barcodes on iPhone.',
      'Barcode lookups try both 12- and 13-digit forms and retry busy servers.',
      'About 160 everyday foods built in from USDA data, plus major sodas; instant offline search.',
      'Saved meals: save any meal and re-log it in one tap at ½× to 2×.',
      'Claude (optional, your API key): meal photo estimates, restaurant lookups, Ask Claude.',
      'Copy your log for a Claude chat (free).',
      'Protein target now depends on whether you lift, with a “How targets are set” explainer.',
      '“Tally was updated” prompt after new versions install.',
    ],
  },
  {
    version: '1.0', date: '2026-10-13',
    items: [
      'First release: barcode scanning (USDA + Open Food Facts), adaptive calorie targets with weekly check-ins, weight trend, food notes and lighter swaps, backups.',
    ],
  },
];
