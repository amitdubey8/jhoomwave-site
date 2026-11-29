/* JHOOMWAVE occasion templates — one source of truth for the homepage hero and the order page.
   Each occasion knows how many names it needs, what to call them, who usually orders it, what to ask for,
   the default voice, the style sample to play, and the line shown on the gift card.
   Season-aware: upcoming() puts the next big date (Valentine's, Diwali, New Year…) first. */
(function () {
  'use strict';
  function season(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    if (m === 12 || (m === 11 && day > 10) || (m === 1 && day <= 2)) return { label: 'New Year', greet: 'Christmas & New Year', when: 'Dec–Jan', src: '/audio/music/merry_christmas_yaara_preview.mp3' };
    if ((m === 9 && day > 14) || m === 10 || m === 11) return { label: 'Diwali', greet: 'Happy Diwali', when: 'Oct–Nov', src: '/audio/jhoomwave_anthem.mp3' };
    if ((m === 2 && day > 14) || m === 3) return { label: 'Holi', greet: 'Happy Holi', when: 'March', src: '/audio/jhoomwave_anthem.mp3' };
    return { label: 'Festival', greet: 'Festival Wishes', when: '', src: '/audio/jhoomwave_anthem.mp3' };
  }
  var S = season(new Date());
  var L = {
    bday: {
      label: 'Birthday', greet: 'Happy Birthday', names: 1,
      n1: 'Their name', ph1: 'Like Riya or Papa', def1: 'Riya',
      line: function (a) { return 'Today belongs to ' + a; },
      src: '/console/audio/songs/jw_song_adult.mp3', voice: 'Female singer',
      rel: ['Son / daughter', 'Wife', 'Husband', 'Friend', 'Brother / sister', 'Mum / dad', 'Grandchild', 'Team / office'],
      hints: ['They love: ', 'A memory: ', 'Nickname: ', 'They always say: '],
      story: "Loves chai and cricket · everyone calls him 'boss' · our Goa trip last year"
    },
    love: {
      label: "Valentine's", greet: 'For My Love', names: 2,
      n1: 'Their name', ph1: 'Like Simran', def1: 'Simran',
      n2: 'Your name', ph2: 'Like Arjun', opt2: true,
      line: function (a, b) { return b ? a + ', from ' + b + ' with all my love' : a + ', you are my favourite song'; },
      src: '/audio/music/chaand_se_zyada_preview.mp3', voice: 'Duet',
      rel: ['Wife', 'Husband', 'Girlfriend', 'Boyfriend', 'Fiancée', 'Fiancé'],
      hints: ['How we met: ', 'Our place or song: ', 'What I call you: ', 'A promise: '],
      story: 'Met in college canteen · I call her Chiku · our first trip was Manali'
    },
    anniv: {
      label: 'Anniversary', greet: 'Happy Anniversary', names: 2, joint: true,
      n1: 'First name', ph1: 'Like Sunil', def1: 'Sunil',
      n2: 'Second name', ph2: 'Like Anita', def2: 'Anita',
      line: function (a, b) { return a + ' & ' + b + ', together forever'; },
      src: '/audio/wedding/anniversary25_sunil_anita.mp3', voice: 'Duet',
      rel: ['Their child', 'For my partner', 'Grandchild', 'Friend', 'Family'],
      hints: ['Years together: ', 'How they met: ', 'Their favourite memory: ', 'What makes them laugh: '],
      story: '25 years · first met at a cousin\'s wedding · scooter rides to India Gate'
    },
    shaadi: {
      label: 'Wedding', greet: 'The Wedding Entry', names: 2, joint: true,
      n1: "Bride's name", ph1: 'Like Meera', def1: 'Meera',
      n2: "Groom's name", ph2: 'Like Aryan', def2: 'Aryan',
      line: function (a, b) { return '3… 2… 1… please welcome ' + a + ' & ' + b; },
      src: '/audio/wedding/entry_v2_aryan_meera.mp3', voice: 'Duet',
      rel: ['Bride / groom', 'Brother / sister', 'Friend', 'Cousin', 'Parents', 'Wedding planner'],
      hints: ['Wedding date: ', 'Moment (entry, sangeet, varmala): ', 'How they met: ', 'Family nicknames: '],
      story: 'Couple entry at the reception · 12 Feb · they met at work in Pune'
    },
    kids: {
      label: 'Kids', greet: 'For Our Little One', names: 2,
      n1: "Child's name", ph1: 'Like Myra', def1: 'Myra',
      n2: "Parents' names", ph2: 'Like Rohan & Isha', opt2: true,
      line: function (a) { return 'Sleep tight, little ' + a; },
      src: '/audio/showcase/lori_myra_hindi.mp3', voice: 'Female singer',
      rel: ['Mum / dad', 'Grandparent', 'Aunt / uncle', 'Family friend'],
      hints: ['Age: ', 'Favourite toy or cartoon: ', 'Pet name at home: ', 'Lori or party song: '],
      story: '1 year old · loves her teddy Bholu · we call her Gudiya'
    },
    parents: {
      label: 'For Parents', greet: 'For Mummy & Papa', names: 2, joint: true,
      n1: 'Mum (name or what you call her)', ph1: 'Like Mummy or Sunita', def1: 'Mummy',
      n2: 'Dad (name or what you call him)', ph2: 'Like Papa or Ramesh', def2: 'Papa',
      line: function (a, b) { return a + ' & ' + b + ', thank you for everything'; },
      src: '/console/audio/songs/jw_song_senior.mp3', voice: 'Male singer',
      rel: ['Son', 'Daughter', 'Grandchild', 'Son / daughter-in-law'],
      hints: ['A sacrifice they made: ', 'Their favourite saying: ', 'A childhood memory: ', "Occasion (birthday, Mother's Day, just because): "],
      story: 'Papa drove me to every exam · Mummy\'s rajma on Sundays'
    },
    siblings: {
      label: 'Siblings', greet: 'Raksha Bandhan', names: 2,
      n1: 'Their name', ph1: 'Like Kabir', def1: 'Kabir',
      n2: 'Your name', ph2: 'Like Ishita', opt2: true,
      line: function (a, b) { return b ? a + ', love from ' + b + ' always' : a + ', my forever partner in crime'; },
      src: '/console/audio/songs/jw_song_adult.mp3', voice: 'Female singer',
      rel: ['Sister', 'Brother', 'Cousin'],
      hints: ['Childhood fights about: ', 'Their nickname: ', 'A secret only you know: ', 'Rakhi, Bhai Dooj or birthday: '],
      story: 'Fought over the TV remote · he calls me Chhutki · now lives in Toronto'
    },
    bhajan: {
      label: 'Devotional', greet: 'A Family Prayer', names: 1,
      n1: 'Family name', ph1: 'Like Sharma', def1: 'Sharma',
      line: function (a) { return 'Blessings on the ' + a + ' family'; },
      src: '/audio/devotional/bhajan_sharma_parivar.mp3?v=3', voice: 'Male singer',
      rel: ['Family member'],
      hints: ['Deity (Krishna, Shiva, Sai…): ', 'Family members to bless: ', 'Occasion (griha pravesh, pooja): ', 'Aarti or bhajan style: '],
      story: 'Krishna bhajan for our griha pravesh · bless Dadi, Papa, Mummy and us'
    },
    fest: {
      label: S.label, greet: S.greet, names: 1,
      n1: 'For (a person, a family or a team)', ph1: 'Like the Kapoor family', def1: 'Kapoors',
      line: function (a) { return S.greet + ', ' + a; },
      src: S.src, voice: 'Duet',
      rel: ['Family', 'Friend', 'Team / office', 'Clients'],
      hints: ['Festival: ', 'From whom: ', 'Inside jokes: ', 'Party or WhatsApp wish: '],
      story: 'New Year wish from our whole family to the Kapoors · they host the best parties'
    }
  };
  var ORDER = ['bday', 'love', 'anniv', 'shaadi', 'kids', 'parents', 'siblings', 'bhajan', 'fest'];

  /* the next big date, so the right occasion is first (no fake urgency: just the calendar) */
  function upcoming(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    if (m === 12 || (m === 11 && day > 10) || (m === 1 && day <= 2)) return { key: 'fest', badge: 'Coming up · Christmas & New Year' };
    if ((m === 1 && day > 2) || (m === 2 && day <= 14)) return { key: 'love', badge: "Coming up · Valentine's Day, 14 Feb" };
    if ((m === 2 && day > 14) || m === 3) return { key: 'fest', badge: 'Coming up · Holi' };
    if (m === 4 || m === 5) return { key: 'parents', badge: "Coming up · Mother's Day, May" };
    if (m === 6) return { key: 'parents', badge: "Coming up · Father's Day, June" };
    if (m === 7 || m === 8) return { key: 'siblings', badge: 'Coming up · Raksha Bandhan' };
    if ((m === 9 && day > 14) || m === 10 || m === 11) return { key: 'fest', badge: 'Coming up · Diwali' };
    return null;
  }
  function order() {
    var u = upcoming(), o = ORDER.slice();
    if (u) { o.splice(o.indexOf(u.key), 1); o.splice(1, 0, u.key); } /* birthday stays first, the season comes second */
    return o;
  }
  /* "Sunil & Anita" for couples, one name otherwise */
  function display(k, a, b) {
    var o = L[k] || L.bday; a = a || o.def1;
    return o.names === 2 && o.joint ? a + ' & ' + (b || o.def2) : a;
  }
  window.JW_OCC = { list: L, order: order, upcoming: upcoming, display: display };
})();
