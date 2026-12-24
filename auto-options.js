/* Shared dropdown choices for Auto Book (TTD accommodation room master). */
(function () {
  const LOCATIONS = ['Tirumala', 'Tirupati', 'Talakona', 'Vontimitta'];
  const AGP_CITIES = ['Tirumala', 'Tirupati (Urban)', 'Tirupati (Rural)', 'Chandragiri Mandal', 'Renigunta Mandal'];
  const CHECK_INS = {
    Tirumala: ['00:00 Hrs to 05:59 Hrs', '06:00 Hrs to 11:59 Hrs', '12:00 Hrs to 17:59 Hrs', '18:00 Hrs to 23:59 Hrs'],
    Tirupati: ['00:00 Hrs to 05:59 Hrs', '06:00 Hrs to 11:59 Hrs', '12:00 Hrs to 17:59 Hrs', '18:00 Hrs to 23:55 Hrs'],
    Talakona: ['05:00 Hrs to 11:59 Hrs', '12:00 Hrs to 19:59 Hrs'],
    Vontimitta: ['00:00 Hrs to 05:59 Hrs', '06:00 Hrs to 11:59 Hrs', '12:00 Hrs to 17:59 Hrs', '18:00 Hrs to 23:59 Hrs']
  };
  const ROOMS = {
    Tirumala: [
      { description: 'Room with 2 beds and attached toilet', tariff: 100 },
      { description: 'Room with 2 beds and attached toilet', tariff: 999 },
      { description: 'AC Room with 2 beds and attached toilet', tariff: 1523.8 }
    ],
    Tirupati: [
      { description: 'Vishnunivasam - 2 Rooms with 4 beds and Two attached toilets', tariff: 504.76 },
      { description: 'Vishnunivasam - AC Room with 01-Double Cot Bed and Attached Toilet', tariff: 800 },
      { description: "Vishnunivasam - 02 A/C's Room with 02-Double Cot Beds and Two-Attached Toilets.", tariff: 1304.76 },
      { description: 'Vishnunivasam - Room with 2 beds and attached toilet', tariff: 304.76 },
      { description: 'Srinivasam - Room with 2 beds and attached toilet', tariff: 200 },
      { description: 'Srinivasam - AC Room with 2 beds and attached toilet', tariff: 400 },
      { description: 'Srinivasam - AC Room with 2 beds and attached toilet', tariff: 600 },
      { description: 'Madhavam - AC Room with 2 beds and attached toilet', tariff: 800 },
      { description: 'Madhavam - AC Room with 2 beds and attached toilet', tariff: 1000 },
      { description: 'Thollappagarden - Room with 2 beds and attached toilet', tariff: 100 },
      { description: 'Thollappagarden - AC Room with 2 beds and attached toilet', tariff: 304.76 }
    ],
    Talakona: [
      { description: 'Talakona Rest House - Room with 2 beds and attached toilet', tariff: 257.14 }
    ],
    Vontimitta: [
      { description: 'Vontimitta - AC Room with 2 beds and attached toilet', tariff: 761.9 },
      { description: 'Vontimitta - AC Room with 4 beds and attached toilet', tariff: 1523.8 }
    ]
  };
  const ALL_CHECK_INS = [...new Set(Object.values(CHECK_INS).flat())];
  const hourly = (start, end) => {
    const out = [];
    for (let h = start; h <= end; h++) {
      const suffix = h < 12 ? 'AM' : 'PM';
      const hour = h % 12 === 0 ? 12 : h % 12;
      out.push(`${hour}:00 ${suffix}`);
    }
    return out;
  };
  const halfHourly = (startMinutes, endMinutes) => {
    const out = [];
    for (let m = startMinutes; m <= endMinutes; m += 30) {
      const h24 = Math.floor(m / 60);
      const suffix = h24 < 12 ? 'AM' : 'PM';
      const hour = h24 % 12 === 0 ? 12 : h24 % 12;
      out.push(`${hour}:${String(m % 60).padStart(2, '0')} ${suffix}`);
    }
    return out;
  };
  const TIME_SLOTS = {
    darshan: hourly(6, 20),
    pld: ['10:00 AM', '3:00 PM'],
    agp: hourly(5, 19),
    arjitha: halfHourly(3 * 60 + 30, 21 * 60),
    vdarshan: hourly(6, 20)
  };
  const TIME_MODE = {
    darshan: 'darshan', spat: 'darshan', srivani: 'darshan',
    pld: 'pld',
    agp: 'agp', apd: 'agp',
    arjitha: 'arjitha', virtual: 'arjitha',
    vdarshan: 'vdarshan'
  };
  const timesFor = mode => {
    const key = TIME_MODE[String(mode || '').toLowerCase()] || 'darshan';
    return TIME_SLOTS[key] || TIME_SLOTS.darshan;
  };
  const norm = value => String(value ?? '').trim().toLowerCase();
  const roomValue = room => `${room.description} (₹${room.tariff})`;
  const roomLabel = room => `${room.description} — ₹${room.tariff}`;

  function setOptions(select, choices, selected, placeholder, preserveUnknown = true) {
    if (!select) return;
    const wanted = String(selected ?? '').trim();
    const seen = new Set();
    const rows = [];
    const add = (value, label) => {
      if (seen.has(value)) return;
      seen.add(value);
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      rows.push(option);
    };
    add('', placeholder || 'First available');
    const list = choices.map(choice => String(choice));
    if (preserveUnknown && wanted && !list.some(choice => norm(choice) === norm(wanted))) list.unshift(wanted);
    list.forEach(choice => add(choice, choice));
    select.replaceChildren(...rows);
    const match = [...select.options].find(option => norm(option.value) === norm(wanted)) || [...select.options].find(option => norm(option.textContent) === norm(wanted));
    select.value = match ? match.value : '';
  }

  function checkInsFor(location) {
    const key = LOCATIONS.find(name => norm(name) === norm(location));
    return key ? CHECK_INS[key] : ALL_CHECK_INS;
  }

  function roomsFor(location) {
    const key = LOCATIONS.find(name => norm(name) === norm(location));
    if (key) return ROOMS[key].map(room => ({ ...room, location: key }));
    return LOCATIONS.flatMap(loc => ROOMS[loc].map(room => ({ ...room, location: loc })));
  }

  function fillTimes(select, mode, selected) {
    setOptions(select, timesFor(mode), selected, 'First available');
  }

  function fillLocations(select, selected, mode = 'accommodation') {
    setOptions(select, mode === 'agp' ? AGP_CITIES : LOCATIONS, selected, 'First available');
  }

  function fillCheckIns(locationSelect, checkInSelect, selected) {
    const location = locationSelect?.value || '';
    setOptions(checkInSelect, checkInsFor(location), selected, 'First available');
  }

  function fillRooms(locationSelect, roomSelect, selected, preserveUnknown = true) {
    if (!roomSelect) return;
    const location = locationSelect?.value || '';
    const wanted = String(selected ?? '').trim();
    const rooms = roomsFor(location);
    const rows = [];
    const addFirst = () => {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'Lowest price first';
      rows.push(option);
    };
    const makeOption = (room) => {
      const option = document.createElement('option');
      option.value = roomValue(room);
      option.textContent = roomLabel(room);
      return option;
    };
    addFirst();
    if (location) {
      rooms.forEach(room => rows.push(makeOption(room)));
    } else {
      LOCATIONS.forEach(loc => {
        const group = document.createElement('optgroup');
        group.label = loc;
        ROOMS[loc].forEach(room => group.append(makeOption({ ...room, location: loc })));
        rows.push(group);
      });
    }
    const allValues = rooms.map(roomValue);
    if (preserveUnknown && wanted && !location && !allValues.some(value => norm(value) === norm(wanted))) {
      const option = document.createElement('option');
      option.value = wanted;
      option.textContent = wanted;
      rows.push(option);
    }
    roomSelect.replaceChildren(...rows);
    const match = [...roomSelect.options].find(option => norm(option.value) === norm(wanted)) || [...roomSelect.options].find(option => norm(option.textContent) === norm(wanted));
    roomSelect.value = match ? match.value : '';
  }

  function locationForRoom(value) {
    const wanted = norm(value);
    if (!wanted) return '';
    for (const loc of LOCATIONS) {
      if (ROOMS[loc].some(room => norm(roomValue(room)) === wanted)) return loc;
    }
    return '';
  }

  function roomIsValidFor(location, value) {
    const wanted = norm(value);
    if (!wanted) return true;
    return roomsFor(location).some(room => norm(roomValue(room)) === wanted);
  }

  window.KolliAutoOptions = {
    LOCATIONS, AGP_CITIES, CHECK_INS, ROOMS, ALL_CHECK_INS, TIME_SLOTS,
    timesFor, checkInsFor, roomsFor, locationForRoom, roomIsValidFor,
    fillTimes, fillLocations, fillCheckIns, fillRooms
  };
})();
