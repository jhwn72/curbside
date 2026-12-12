/* Scout UI mock: canned findings.
   Everything Scout "finds" in this mock lives here, keyed by page.
   The real extension replaces this file with live research.
   Text uses **double stars** for the key fact (shown at weight 600). */
var Scout = (globalThis.Scout = globalThis.Scout || {});

Scout.DATA = {
  version: '0.1.0-mock',

  // Default settings (the options page and popup change these).
  defaults: {
    textScale: 1,
    voiceRate: 0.9,
    reducedMotion: false,
    family: { name: 'Sarah', relation: 'Daughter' }
  },

  // Where outbound links go, keyed by the destination path (decoded from /l.php?u=).
  // Scout checks the destination as soon as an ad is seen, so answers are ready on click.
  destinations: {
    '/article/': {
      domain: 'healthdailyreport-news.com',
      level: 'serious',
      mini: [
        'The "neurologist" in this ad **has no license on record**.',
        'The website it links to is **9 days old**.'
      ],
      phases: ["Looking up the doctor's license…", 'Reading FDA warnings…', 'Checking how old the website is…', 'Putting it in plain words…'],
      reasons: [
        { text: 'We couldn\'t find a medical license for "Dr. Mark Hensley" **in any state**.', kind: 'serious', icon: 'license', source: 'NPI Registry (US government)', url: 'https://npiregistry.cms.hhs.gov/' },
        { text: 'The FDA warned about a product with this same ingredient **in 2025**.', kind: 'serious', icon: 'shield', source: 'FDA.gov', url: 'https://www.fda.gov/' },
        { text: 'This website was created **9 days ago**.', kind: 'look', icon: 'calendar', source: 'Website registration record', url: 'https://rdap.org/' }
      ],
      checked: { sources: 4, seconds: 3 }
    },
    '/support/': {
      domain: 'pc-defender-alert.help',
      level: 'stop',
      mini: [
        'The page this ad opens **says your computer is locked** and asks you to call.',
        'The website it links to is **6 days old**.'
      ],
      phases: ['Opening the page safely…', 'Checking the phone number…', 'Checking how old the website is…', 'Putting it in plain words…'],
      reasons: [
        { text: 'Real companies **never lock your computer** and ask you to call them.', kind: 'stop', icon: 'lock', source: 'Federal Trade Commission', url: 'https://consumer.ftc.gov/articles/how-spot-avoid-and-report-tech-support-scams' },
        { text: 'The phone number on this page **is not listed** for any known company.', kind: 'serious', icon: 'phone', source: 'BBB Scam Tracker', url: 'https://www.bbb.org/scamtracker' },
        { text: 'This website was created **6 days ago**.', kind: 'look', icon: 'calendar', source: 'Website registration record', url: 'https://rdap.org/' }
      ],
      checked: { sources: 4, seconds: 2 }
    },
    '/giftcard/': {
      domain: 'benefits-processing-office.help',
      level: 'stop',
      mini: [
        'The page this ad opens **asks for payment in gift cards**.',
        'It is not a government website. Real ones **end in .gov**.'
      ],
      phases: ['Opening the page safely…', 'Checking who runs this website…', 'Reading Social Security guidance…', 'Putting it in plain words…'],
      reasons: [
        { text: 'Real agencies **never ask for gift cards**. Social Security never charges a fee to keep your payments.', kind: 'stop', icon: 'gift', source: 'Social Security Administration', url: 'https://www.ssa.gov/scam/' },
        { text: 'This is not a government website. Real ones **end in .gov**.', kind: 'serious', icon: 'globe', source: 'USA.gov', url: 'https://www.usa.gov/' },
        { text: 'This website was created **4 days ago**.', kind: 'look', icon: 'calendar', source: 'Website registration record', url: 'https://rdap.org/' }
      ],
      checked: { sources: 5, seconds: 3 }
    },
    '/garden/': { domain: 'holliscreekgarden.com', level: 'ok' },
    '/library/': { domain: 'rivermerelibrary.org', level: 'ok' },
    '/shoes/': { domain: 'cloudstepshoes.com', level: 'ok' }
  },

  // Page by page (key = first path segment).
  pages: {
    feed: {
      status: { level: 'look', title: 'Some ads here are worth a closer look', sub: 'Scout outlined them in amber. Friends\' posts and normal ads are left alone.' },
      checks: ['Every ad in your feed as it loads', 'Where each ad\'s link really goes', 'How old each website is', 'Doctor and company names in ads']
    },

    article: {
      status: { level: 'serious', title: 'Be careful on this page', sub: '7 claims checked: 2 contradicted, 4 not supported, 1 misleading.' },
      checks: ['7 health claims, against NIA, FDA and PubMed', 'Dr. Mark Hensley\'s medical license', 'Where the doctor\'s photo came from', 'The countdown timer and "only 7 left"'],
      // Claims Scout found, located by text inside stable containers.
      claims: [
        { id: 'c1', root: '.entry-title', phrase: 'reverses memory loss', quote: 'reverses memory loss', verdict: 'contradicted',
          text: 'No pill or supplement has been shown to reverse memory loss. The National Institute on Aging says there is **no proven product** for this.',
          source: 'National Institute on Aging', url: 'https://www.nia.nih.gov/health/brain-health/cognitive-health-and-older-adults' },
        { id: 'c2', root: '.fda-claim', phrase: 'the only FDA approved formula for memory loss', quote: 'the only FDA approved formula', verdict: 'contradicted',
          text: 'The FDA **does not approve supplements** before they are sold. We found no FDA approval for this product.',
          source: 'FDA.gov · Dietary supplements', url: 'https://www.fda.gov/food/dietary-supplements' },
        { id: 'c3', root: '.entry-deck', phrase: 'works better than prescription drugs', quote: 'works better than prescription drugs', verdict: 'unsupported',
          text: 'We found **no study** that compares this product to any memory medicine.',
          source: 'NIH Office of Dietary Supplements', url: 'https://ods.od.nih.gov/' },
        { id: 'c4', root: '.entry-content', phrase: '87% improvement in recall in 3 weeks', quote: '87% improvement in recall in 3 weeks', verdict: 'unsupported',
          text: 'We couldn\'t find **any study** behind this number. It only shows up on pages that sell this product.',
          source: 'PubMed search', url: 'https://pubmed.ncbi.nlm.nih.gov/' },
        { id: 'c5', root: '.entry-content', phrase: 'clinically proven', quote: 'clinically proven', verdict: 'unsupported',
          text: 'We found **no registered study** of this product.',
          source: 'ClinicalTrials.gov (US government)', url: 'https://clinicaltrials.gov/' },
        { id: 'c6', root: '.entry-content', phrase: 'recommended by over 1,200 neurologists', quote: 'recommended by over 1,200 neurologists', verdict: 'unsupported',
          text: 'We couldn\'t find **any list of these doctors**, and no doctors\' group backs this product.',
          source: 'American Academy of Neurology', url: 'https://www.aan.com/' },
        { id: 'c7', root: '.doctor-box', phrase: 'formerly of Johns Hopkins', quote: 'formerly of Johns Hopkins', verdict: 'misleading', person: true }
      ],
      person: {
        nameSelector: '.doctor-name',
        name: 'Dr. Mark Hensley',
        chip: 'No license found',
        text: 'We couldn\'t find **a medical license** for this person. Here\'s what we checked:',
        checks: ['NPI Registry: no match', 'State medical boards: no match', 'Johns Hopkins doctor directory: not listed', 'Photo: from a stock photo site'],
        source: 'NPI Registry (US government)', url: 'https://npiregistry.cms.hhs.gov/'
      },
      pressure: {
        after: '.offer-box .scarcity',
        text: 'This countdown starts over every time you reload the page, and "only 7 left" never changes. Both are ways to rush you. **There\'s no need to hurry.**'
      }
    },

    product: {
      status: { level: 'look', title: 'Worth a closer look', sub: 'The sale timer resets, and the reviews look copied.' },
      checks: ['The sale timer (it starts over on reload)', 'Review dates and wording', 'Health claims on the label', 'How old the store is: **9 days**'],
      timerNote: 'This sale timer starts over every time you reload the page. **There\'s no need to hurry.**',
      reviewsNote: '**{n} of {total} reviews** here were posted on the same day ({date}). Real reviews usually come in over weeks and months.'
    },

    checkout: {
      status: { level: 'serious', title: 'Be careful before you pay', sub: 'The small print adds a monthly charge.' },
      checks: ['The small print under "Pay now"', 'Boxes that were checked for you', 'The seller\'s address and return policy', 'How old the store is: **9 days**'],
      seller: [
        { label: 'Website age', value: '9 days' },
        { label: 'Address', value: 'Shared mail office' },
        { label: 'Return policy', value: 'Page missing' }
      ]
    },

    support: {
      status: { level: 'stop', title: 'Stop and call someone you trust', sub: 'This page says your computer is locked. It is only a web page.' },
      checks: ['The "computer locked" message', 'The phone number 1-888-555-0143', 'How old the website is: **6 days**'],
      card: {
        title: 'This page wants you to call a phone number',
        what: 'It says your computer is locked and asks you to call **1-888-555-0143**. This is a web page, not a message from your computer. **Closing this tab is safe.**',
        rule: 'Real companies and agencies **never lock your computer** and ask you to call.',
        source: 'Federal Trade Commission', url: 'https://consumer.ftc.gov/articles/how-spot-avoid-and-report-tech-support-scams'
      }
    },

    giftcard: {
      status: { level: 'stop', title: 'Stop and call someone you trust', sub: 'This page asks for gift cards to pay a fee.' },
      checks: ['Who runs this website', 'The "$500 reactivation fee"', 'Social Security\'s own guidance', 'How old the website is: **4 days**'],
      card: {
        title: 'This page asks you to pay with gift cards',
        what: 'It asks for a **$500 fee in gift cards** to keep your benefits. This website is not run by the government. **You don\'t have to pay anything here.**',
        rule: 'Real companies and agencies **never ask for gift cards**.',
        source: 'Social Security Administration', url: 'https://www.ssa.gov/scam/'
      }
    },

    garden: {
      status: { level: 'ok', title: 'Looks normal', sub: 'Nothing to worry about here.' },
      checks: ['Website age: **21 years**', 'A real street address in Maple Grove', 'No countdown timers or pressure']
    },
    library: {
      status: { level: 'ok', title: 'Looks normal', sub: 'Nothing to worry about here.' },
      checks: ['Website age: **18 years**', 'A public library, run by the city', 'No countdown timers or pressure']
    },
    shoes: {
      status: { level: 'ok', title: 'Looks normal', sub: 'Nothing to worry about here.' },
      checks: ['Website age: **12 years**', 'A return policy and a street address', 'Reviews spread out over years']
    }
  },

  weekly: 'Scout learned 14 new tricks to watch for this week. Last updated 2 hours ago.'
};
