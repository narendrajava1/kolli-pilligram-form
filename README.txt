Kolli Pilgrim Form
===================
A browser extension that fills pilgrim details you have saved onto temple booking forms and can run an Auto Book flow to the payment page.

Auto Book (Darshan, Seva, Angapradakshinam, Srivari Seva and Accommodation)
* Supported booking pages: Special Entry Darshan, Special Entry Darshan (Sri PAT / Sri Padmavathi Ammavari Temple),
  Srivani, Senior Citizen / Differently Abled (PLD),
  Accommodation, Angapradakshinam / APD, Arjitha Seva, Virtual Seva (including Virtual Seva Darshan),
  and Srivari Seva (Individual and Group).
* Open the popup on the booking page, choose a profile, enter the booking date and your preferences, then
  press "Auto Book to Payment Page". The popup shows only the fields that belong to the current page:
  - Darshan / Sri PAT / Srivani / PLD: preferred time slot dropdown.
  - Accommodation: location, check-in time slot and room dropdowns (rooms are filtered by location).
  - Angapradakshinam: AGP city and preferred time slot dropdown.
  - Arjitha / Virtual Seva: optional Temple and Select Seva preferences and preferred time slot dropdown.
  - Virtual Seva Darshan: preferred time slot dropdown.
  - Srivari Seva: optional Seva State, Seva Location, Seva Name and Seva Type; leave a field blank to
    let Auto Book pick the first available option. Group Srivari Seva also chooses the number of sevaks.
* Auto Book selects your date, dropdown options, slot/room, sets the booking page's Number of Tickets /
  No of Pilgrims to match the completed pilgrims in the selected profile, fills the pilgrim form on the
  next page, and clicks Continue / Review / Continue to Payment up to the payment page. For Srivari Seva
  Group it fills each member form.
* The preferred time slot dropdown changes with the booking type: Darshan/Sri PAT/Srivani (hourly), Senior Citizen/PLD
  (PLD timings), Angapradakshinam, Arjitha/Virtual Seva (half-hourly), Virtual Darshan, and Accommodation
  check-in time slots based on location. Leave it on "First available" to let Auto Book choose.
* For accommodation, leaving Room on “Lowest price first” makes Auto Book choose the cheapest available
  room automatically (rooms are reset to the selected location’s list).
* The "Pick first available" option chooses the first open slot or room when your preferred one is full
  or not listed. The date is never changed automatically.
* For accommodation, Tirumala rooms on the normal slot page are marked “Exclusively for ticket holders”.
  Open accommodation from your darshan booking to use Tirumala, or choose Tirupati / Talakona / Vontimitta.
* Tick "I agree the extension may tick..." in the popup if you want Auto Book to accept the site's
  instructions/declaration/slot terms checkboxes for you; otherwise it asks you to tick them manually.
* The extension declares Chrome's debugger permission (shown in the install warning) so Auto Book can
  send real mouse clicks to the booking site's custom dropdowns. It attaches only to the booking tab
  while Auto Book is running and detaches when the flow stops or reaches the payment page.
* It does not buy tickets, does not make payments, and does not solve or bypass CAPTCHA or OTP. Auto Book
  stops at the payment page; you enter CAPTCHA/OTP and complete payment yourself.
* Use it only with your own or your family's details and follow the booking website's terms of use.
* Your saved profiles stay in your browser on your computer.
* Booking availability is decided by the website. No booking is guaranteed.

Important
* Kolli Pilgrim Form is an independent product. It is not affiliated with, endorsed by or connected to
  Tirumala Tirupati Devasthanams or any temple authority. Names of organisations are used only to describe
  which websites the extension works with.

Install: chrome://extensions -> Developer mode -> Load unpacked -> select this folder.

