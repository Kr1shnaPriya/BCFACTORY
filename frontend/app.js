(function(){
"use strict";
try {
document.getElementById('year').textContent = new Date().getFullYear();

/* ============================================================
   API — the server database is the single source of truth.
   Nothing staff edit is ever kept only inside this browser: a change
   is either saved on the server (and so appears on every device) or it
   fails with a visible message. No silent local-only saves.
   ============================================================ */
const API = '/api';
class ApiError extends Error {
  constructor(message, status){ super(message); this.status = status; }
  get network(){ return this.status === 0; }
}
async function apiFetch(path, options={}, timeoutMs=20000){
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), timeoutMs); // generous: free hosts "cold start" slowly
  try{
    const res = await fetch(API + path, {...options, signal: controller.signal});
    let data = null;
    try{ data = await res.json(); }catch(e){ /* empty body */ }
    if (!res.ok){ const e = new ApiError((data && data.error) || ('Request failed (' + res.status + ')'), res.status); e.data = data; throw e; }
    return data;
  }catch(err){
    if (err instanceof ApiError) throw err;
    throw new ApiError(err && err.name === 'AbortError'
      ? 'The server took too long to respond. Please try again.'
      : 'Could not reach the server. Check your internet connection and try again.', 0);
  }finally{ clearTimeout(timer); }
}
let BACKEND_AVAILABLE = false;

function toast(message, kind, ms){
  const el = document.createElement('div');
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = message;
  el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(92vw,460px);padding:12px 18px;border-radius:3px;font-weight:600;font-size:13.5px;line-height:1.4;z-index:99999;box-shadow:0 8px 28px rgba(0,0,0,.28);color:#fff;text-align:center;background:' + (kind === 'error' ? '#8a1f2b' : kind === 'warn' ? '#B08A3E' : '#332A22');
  document.body.appendChild(el);
  setTimeout(()=>{ el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(()=>el.remove(), 450); }, ms || 4500);
}
async function withBusy(btn, label, fn){
  if (!btn) return fn();
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  try{ return await fn(); } finally { btn.disabled = false; btn.textContent = original; }
}
function saveFailed(err){
  toast('Not saved: ' + ((err && err.message) || 'that photo could not be read — try a JPG or PNG.'), 'error', 7000);
  if (err && err.status === 404) refreshMenu(true); // e.g. someone removed that item on another device
}
function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* ============================================================
   DEFAULT DATA (verbatim from the Biscotti menu screenshots)
   Each category ships with a real photo URL (shown when the
   browser can load external images) AND an illustrated
   fallback (shown instantly, always works, no network needed).
   ============================================================ */
const DEFAULT_CATEGORIES = [
  { id:'classic', name:'Classic Collection', tagline:'Everyday classics, extraordinary flavour.', desc:'Timeless favourites, lovingly crafted with familiar flavours and beautifully balanced textures.',
    image:'hero-images/hero-classic.jpg', tone:'classic' },
  { id:'signature', name:'Signature Cakes', tagline:"Master baker's finest creations.", desc:'Bold, unique flavours and artful designs, created to make every celebration unforgettable.',
    image:'hero-images/hero-signature.jpg', tone:'signature' },
  { id:'premium', name:'Premium Cakes', tagline:'Taste the pinnacle of perfection.', desc:'Luxurious flavours, exquisite textures, and indulgent creations crafted for truly special moments.',
    image:'hero-images/hero-premium.jpg', tone:'premium' },
  { id:'fresh', name:'Fresh & Fruity Series', tagline:'Light, fresh, and naturally indulgent.', desc:'A refreshing celebration of vibrant fruits, delicate creams, and naturally delightful flavours.',
    image:'hero-images/hero-fresh.jpg', tone:'fresh' },
  { id:'cheesecake', name:'Baked Cheesecake Favourites', tagline:'The pinnacle of cheesecake perfection.', desc:'Rich, creamy, and beautifully baked, with irresistible flavours crafted for true cheesecake lovers.',
    image:'hero-images/hero-cheesecake.jpg', tone:'cheesecake' },
  { id:'royal', name:'Royal Delight Cakes', tagline:'A regal feast for the senses.', desc:'Opulent flavours, luxurious layers, and exquisite finishes designed to make every bite feel extraordinary.',
    image:'hero-images/hero-royal.jpg', tone:'royal' },
  { id:'regular', name:'Regular Cakes', tagline:'Simple flavours, infinite comfort.', desc:'Familiar favourites made with care— simple, delicious, and perfect for everyday celebrations.',
    image:'hero-images/hero-regular.jpg', tone:'regular' },
];

const DEFAULT_PRODUCTS = {
  classic:[
    {n:'Black Forest', p:750, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small size ₹430','Mini cake ₹280']},
    {n:'Litchy Butterscotch', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Dark Vancho', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹400']},
    {n:'Chocolate Sachar Cake', p:900, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹470','Mini cake ₹340']},
    {n:'Praline Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Fruit Vancho Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹400']},
    {n:'Choco Fancy Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Milk Vancho Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹400']},
    {n:'Mango Cake', p:850, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹470','Mini cake ₹340']},
    {n:'Dates & Carrot Cake', p:550, t:[]},
    {n:'Choco Flacks Cake', p:800, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹450','Mini cake ₹320']},
    {n:'Choco Rock', p:1250, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹680','Mini cake ₹530']},
    {n:'Litchi Almond Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Red Forest Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Rich Blueberry Cake', p:1150, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630','Mini cake ₹450']},
    {n:'Strawberry Cake', p:850, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹470','Mini cake ₹340']},
  ],
  signature:[
    {n:'Butterscotch Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Pineapple Cake', p:850, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹470','Mini cake ₹340']},
    {n:'Nutty Bubbly Cake', p:1150, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630','Mini cake ₹450']},
    {n:'White Forest Cake', p:800, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹450','Mini cake ₹320']},
    {n:'White Vancho Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹400']},
    {n:'Choco Nutlayer Cake', p:1050, t:['Pastry ₹100','Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹400']},
    {n:'Redvelvet Cake', p:1150, t:['2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630','Small cake ₹450']},
    {n:'Choco Holiks Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹420']},
    {n:'Spanish Delight', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹420']},
    {n:'Brownie Cake', p:1100, t:[]},
    {n:'Choco Truffle Cake', p:1150, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630','Mini cake ₹450']},
    {n:'Irish Coffee Cake', p:1000, t:['Small Cake ₹550','Mini Cake ₹400','Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100']},
    {n:'Caramel Fudge Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹420']},
    {n:'Choco Fudge Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹420']},
    {n:'Lavender Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100']},
    {n:'Vancho Delight Cake', p:1050, t:['Pastry ₹100','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Eggfree extra charge included','Small cake ₹580','Mini cake ₹400']},
    {n:'Honey Nut Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630']},
    {n:'Oreo Cake', p:950, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Pista Cake', p:1050, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹580','Mini cake ₹400']},
  ],
  premium:[
    {n:'Lotus Biscoff Cake', p:1400, t:['2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Small cake ₹800']},
    {n:'Raffaello Cake', p:1500, t:['2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100']},
    {n:'Nutella Cake', p:1250, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Small cake ₹680','Mini cake ₹530']},
    {n:'Rich Choco Almond Cake', p:1500, t:['2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100']},
    {n:'Rainbow Cake', p:1300, t:[]},
    {n:'Cappuccino Cake', p:950, t:['Eggfree extra charge included','Tier Charge/Kg ₹100','Small cake ₹530','Mini cake ₹370']},
    {n:'Fruit & Nut Cake', p:1400, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Small cake ₹800','Mini cake ₹600']},
    {n:'Rich Chocolate Gateaux', p:1600, t:[]},
    {n:'Dry Fruits Cake', p:1400, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Small cake ₹800','Mini cake ₹600']},
    {n:'Malai Pista Cake', p:1150, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630','Mini cake ₹450']},
    {n:'Choco Nut Cake', p:1300, t:['Small Cake ₹700','2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Mini cake ₹530']},
    {n:'Choco Red Velvet Cake', p:1400, t:['2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Small cake ₹800','Mini cake ₹600']},
    {n:'Ferrero Rocher Cake', p:1600, t:['Pastry ₹140','Tier Charge/Kg ₹100','2 Layer Charge/Kg ₹100']},
    {n:'Choco Hazelnut Cake', p:1700, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100','Small cake ₹900','Pastry ₹170']},
    {n:'Crunchy Nut Cake', p:1250, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹680','Mini cake ₹530']},
    {n:'Rich Almond Cake', p:1500, t:['2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100']},
    {n:'Choco Berry Almond Cake', p:1500, t:['2 Layer Charge/Kg ₹100','Tier Charge/Kg ₹100']},
    {n:'Red Vancho Cake', p:1150, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹630']},
  ],
  fresh:[
    {n:'Fruit Alize Cake', p:1400, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100']},
    {n:'Choco Fruit Gateaux', p:1400, t:['Eggfree extra charge included']},
    {n:'Fresh Fruits Cake', p:1250, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100']},
    {n:'Royal Fruit Gateaux', p:1600, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹100']},
  ],
  cheesecake:[
    {n:'Blueberry Cheese Cake', p:1600, t:[]},
  ],
  royal:[
    {n:'Pistachio Kunafa Gateaux', p:2100, t:[]},
    {n:'Berry Pistachio Gateaux', p:1900, t:[]},
  ],
  regular:[
    {n:'Vanilla Cake', p:680, t:['Eggfree extra charge included','2 Layer Charge/Kg ₹50','Tier Charge/Kg ₹100','Small cake ₹370','Mini cake ₹260']},
  ],
};

/* "Customise Your Cake" form, note messages, add-ons: used until the server's (staff-editable) copy arrives. */
const DEFAULT_ORDER_FORM = {
  "title": "Customise Your Cake",
  "subtitle": "Share your preferences and we'll confirm your order on WhatsApp.",
  "styles": [
    {
      "id": "two_layer",
      "label": "Two Layer Cake",
      "enabled": true
    },
    {
      "id": "tier",
      "label": "Tier Cake",
      "enabled": true
    },
    {
      "id": "heart",
      "label": "Heart-Shaped Cake",
      "perKg": 0,
      "enabled": true
    },
    {
      "id": "egg_free",
      "label": "Egg-Free Cake",
      "perKg": 0,
      "enabled": true
    }
  ],
  "styleNote": "1.5 kg is available exclusively with the Two Layer Cake option.",
  "delivery": {
    "freeKm": 5,
    "perKm": 10,
    "freeMinOrder": 400
  },
  "addonsTitle": "Add-ons",
  "addonsSubtitle": "Make your celebration extra special! Choose from our available add-ons or skip this step.",
  "addonsNote": "You can select multiple add-ons or skip this step.",
  "weights": [
    {
      "id": "1",
      "label": "1 kg",
      "enabled": true,
      "kg": 1,
      "styles": [
        "two_layer",
        "heart",
        "egg_free"
      ]
    },
    {
      "id": "1.5",
      "label": "1.5 kg",
      "enabled": true,
      "kg": 1.5,
      "styles": [
        "two_layer",
        "heart",
        "egg_free"
      ]
    },
    {
      "id": "2",
      "label": "2 kg",
      "enabled": true,
      "kg": 2
    },
    {
      "id": "3",
      "label": "3 kg",
      "enabled": true,
      "kg": 3
    },
    {
      "id": "small",
      "label": "Small Cake",
      "enabled": true,
      "styles": [
        "egg_free"
      ]
    },
    {
      "id": "mini",
      "label": "Mini Cake",
      "enabled": true,
      "styles": []
    }
  ],
  "groups": [
    {
      "id": "same_day",
      "name": "Same-Day Cakes (4–6 Hours)",
      "note": "Please place your order 4–6 hours in advance."
    },
    {
      "id": "fresh",
      "name": "Fresh & Fruity Cakes (24 Hours)",
      "note": "Please place your order at least 24 hours in advance."
    },
    {
      "id": "premium",
      "name": "Premium & Specialty Cakes (24–48 Hours)",
      "note": "Please place your order 24–48 hours in advance."
    },
    {
      "id": "cheesecake",
      "name": "Baked Cheesecakes (48 Hours)",
      "note": "Please place your order at least 48 hours in advance."
    },
    {
      "id": "custom",
      "name": "Custom & Tiered Cakes (48–72 Hours)",
      "note": "Please place your order 48–72 hours in advance."
    }
  ],
  "texts": {
    "czSecStyleTitle": "Select Your Cake Style",
    "czSecStyleHelp": "Choose your preferred cake finish.",
    "czSecWeightTitle": "Select Your Cake Weight",
    "czSecWeightHelp": "Choose the size that suits your occasion.",
    "czSecDateTitle": "Preferred Date & Time",
    "czSecDateHelp": "Availability depends on the cake type and preparation time.",
    "czSecMessageTitle": "Message on Cake",
    "czMessagePlaceholder": "E.g. Happy Birthday, Love You...",
    "czSecSpecialTitle": "Special Requests",
    "czSpecialPlaceholder": "Share any additional preferences or special instructions...",
    "czSecContactTitle": "Your Contact Details",
    "czLabelName": "Full Name",
    "czLabelPhone": "Contact Number",
    "czLabelAddress": "Delivery Address",
    "czSecAllergyTitle": "Allergen Information",
    "czSecAllergyHelp": "Do you have any allergies or dietary requirements?",
    "czAllergyPlaceholder": "Please specify (if any)...",
    "czSecDeliveryTitle": "Delivery & Collection",
    "czDeliveryCollection": "Takeaway / Collection",
    "czDeliveryHome": "Home Delivery",
    "czSummaryTitle": "Your Order Summary",
    "czNextButton": "Next",
    "aoAmountLabel": "Estimated Amount",
    "aoSkipButton": "Skip Add-ons",
    "aoGoButton": "Continue to WhatsApp",
    "czShortTitle": "Add Your Next Cake",
    "czShortHelp": "We'll use the same name, contact number, date, time and delivery details as your first cake.",
    "aoMoreButton": "Add another cake",
    "czPrevHeading": "Already in your order",
    "czMaxMsg": "You've reached the maximum number of cakes for one order."
  },
  "multi": { "maxCakes": 2, "maxQty": 10, "qtyEnabled": true }
};
const DEFAULT_ADDONS = [
  {
    "id": "d1",
    "name": "Birthday Cap",
    "desc": "A fun little extra for the birthday celebration.",
    "price": 50,
    "image": "addons/birthday-cap.jpg"
  },
  {
    "id": "d2",
    "name": "Hangings",
    "desc": "Beautiful hangings to add more joy to the occasion.",
    "price": 100,
    "image": "addons/hangings.jpg"
  },
  {
    "id": "d3",
    "name": "Bouquet",
    "desc": "A fresh bouquet to make the moment special.",
    "price": 250,
    "image": "addons/bouquet.jpg"
  },
  {
    "id": "d4",
    "name": "Chocolates",
    "desc": "A sweet addition to your celebration.",
    "price": 200,
    "image": "addons/chocolates.jpg"
  }
];
// which cake belongs to which order-notice group (mirrors backend/seed/lead-groups.seed.json)
const DEFAULT_LEAD_GROUPS = {
  "Black Forest": "same_day",
  "Litchy Butterscotch": "same_day",
  "Dark Vancho": "same_day",
  "Chocolate Sachar Cake": "same_day",
  "Praline Cake": "same_day",
  "Choco Fancy Cake": "same_day",
  "Milk Vancho Cake": "same_day",
  "Choco Flacks Cake": "same_day",
  "Choco Rock": "same_day",
  "White Forest Cake": "same_day",
  "White Vancho Cake": "same_day",
  "Butterscotch Cake": "same_day",
  "Pineapple Cake": "same_day",
  "Vanilla Cake": "same_day",
  "Oreo Cake": "same_day",
  "Choco Truffle Cake": "same_day",
  "Brownie Cake": "same_day",
  "Fresh Fruits Cake": "fresh",
  "Fruit Alize Cake": "fresh",
  "Choco Fruit Gateaux": "fresh",
  "Royal Fruit Gateaux": "fresh",
  "Strawberry Cake": "fresh",
  "Mango Cake": "fresh",
  "Lotus Biscoff Cake": "premium",
  "Raffaello Cake": "premium",
  "Ferrero Rocher Cake": "premium",
  "Choco Hazelnut Cake": "premium",
  "Rich Chocolate Gateaux": "premium",
  "Rich Almond Cake": "premium",
  "Choco Berry Almond Cake": "premium",
  "Pistachio Kunafa Gateaux": "premium",
  "Berry Pistachio Gateaux": "premium",
  "Blueberry Cheese Cake": "cheesecake"
};
function mergeOrderForm(f){
  f = f || {};
  const pick = (list, id) => (Array.isArray(list) ? list : []).find(x => x && x.id === id) || {};
  const D = DEFAULT_ORDER_FORM;
  const texts = {};
  Object.keys(D.texts).forEach(k => { texts[k] = (f.texts && typeof f.texts[k] === 'string' && f.texts[k]) || D.texts[k]; });
  return {
    ...D, ...f,
    styles: D.styles.map(d => ({ ...d, ...pick(f.styles, d.id) })),
    weights: (Array.isArray(f.weights) && f.weights.length ? f.weights : D.weights).map(w => ({ ...(D.weights.find(d => d.id === w.id) || {}), ...w })),
    groups: Array.isArray(f.groups) ? f.groups.map(g => ({ ...g })) : D.groups.map(g => ({ ...g })),
    texts,
    multi: { ...D.multi, ...(f.multi || {}) },
    delivery: { ...D.delivery, ...(f.delivery || {}) }
  };
}

const BAKEROOM_IMAGE_DEFAULT = 'https://images.pexels.com/photos/17283922/pexels-photo-17283922.jpeg?auto=compress&cs=tinysrgb&w=1400';

/* Real Biscotti cake photography for the Bake Room gallery — substituted at
   build time: relative "gallery/xx.jpg" files for the deployed site, or
   inline base64 images for the single-file standalone preview. */
const GALLERY_IMAGES = ["gallery/gallery-01.jpg", "gallery/gallery-02.jpg", "gallery/gallery-03.jpg", "gallery/gallery-04.jpg", "gallery/gallery-05.jpg", "gallery/gallery-06.jpg", "gallery/gallery-07.jpg", "gallery/gallery-08.jpg", "gallery/gallery-09.jpg", "gallery/gallery-10.jpg", "gallery/gallery-11.jpg", "gallery/gallery-12.jpg", "gallery/gallery-13.jpg", "gallery/gallery-14.jpg", "gallery/gallery-15.jpg", "gallery/gallery-16.jpg", "gallery/gallery-17.jpg", "gallery/gallery-18.jpg", "gallery/gallery-19.jpg", "gallery/gallery-20.jpg", "gallery/gallery-21.jpg", "gallery/gallery-22.jpg", "gallery/gallery-23.jpg", "gallery/gallery-24.jpg", "gallery/gallery-25.jpg", "gallery/gallery-26.jpg", "gallery/gallery-27.jpg", "gallery/gallery-28.jpg", "gallery/gallery-29.jpg", "gallery/gallery-30.jpg", "gallery/gallery-31.jpg", "gallery/gallery-32.jpg", "gallery/gallery-33.jpg", "gallery/gallery-34.jpg"];

const MENU_CACHE_KEY = 'biscottiMenuCacheV3';   // read-only copy of the last menu the SERVER sent (for instant paint)
const ADMIN_SESSION_KEY = 'biscottiStaffSession'; // tab-only (sessionStorage) login token
// Earlier versions kept menu edits and the staff password in this browser. Those copies
// are obsolete (and the password one was a security risk), so clear them.
try{ localStorage.removeItem('biscottiMenuStateV2'); localStorage.removeItem('biscotti_auth_v1'); }catch(e){}

/* ============================================================
   ILLUSTRATED FALLBACK SYSTEM
   Every photo slot on the page shows a real <img> on top of an
   always-visible, hand-drawn cake illustration. If the photo
   can't load (offline preview, blocked network, broken link),
   the illustration underneath is what the visitor sees —
   so there is never a blank box.
   ============================================================ */
const TONES = {
  classic:    { base:'#4a2a1e', accent:'#8a3b2e', top:'cherry'   },
  signature:  { base:'#4a3416', accent:'#e8c988', top:'swirl'    },
  premium:    { base:'#3a1219', accent:'#d4af5a', top:'gold'     },
  fresh:      { base:'#47612f', accent:'#a3c96b', top:'fruit'    },
  cheesecake: { base:'#7a5f34', accent:'#f3e8d0', top:'cream'    },
  royal:      { base:'#3f4a1f', accent:'#d8be86', top:'gold'     },
  regular:    { base:'#7a5c3a', accent:'#f7ecd6', top:'rose'     },
  chocolate:  { base:'#2c1811', accent:'#6b3f2e', top:'drizzle'  },
  redvelvet:  { base:'#5c1520', accent:'#f3e8d0', top:'cream'    },
  caramel:    { base:'#6b4118', accent:'#d8a34b', top:'drizzle'  },
  coffee:     { base:'#3c2a1c', accent:'#a9825a', top:'bean'     },
  oreo:       { base:'#221c1a', accent:'#f3e8d0', top:'cream'    },
  rainbow:    { base:'#caa46a', accent:'#e8dcc4', top:'stripe'   },
  nutty:      { base:'#6b4726', accent:'#c98a3f', top:'nut'      },
  lavender:   { base:'#6f6187', accent:'#cdbfe0', top:'rose'     },
};

const KEYWORD_TONES = [
  [/cheesecake|cheese cake/i, 'cheesecake'],
  [/pistachio/i, 'royal'],
  [/red ?velvet/i, 'redvelvet'],
  [/carrot|dates/i, 'nutty'],
  [/rainbow/i, 'rainbow'],
  [/oreo/i, 'oreo'],
  [/caramel|butterscotch|toffee|fudge/i, 'caramel'],
  [/coffee|cappuccino|irish/i, 'coffee'],
  [/lavender/i, 'lavender'],
  [/almond|hazelnut|praline|dry ?fruit|crunchy|honey ?nut|nutty/i, 'nutty'],
  [/fruit|berry|strawberry|blueberry|mango|litchi|lychee|pineapple|fresh/i, 'fresh'],
  [/vanilla|white|milk/i, 'regular'],
  [/gold|kunafa|royal/i, 'royal'],
  [/choco|chocolate|dark|truffle|ferrero|nutella|brownie|biscoff|spanish|holiks|rock|flacks|raffaello/i, 'chocolate'],
];

function assignTone(catId, name){
  for (const [re, tone] of KEYWORD_TONES){
    if (re.test(name)) return tone;
  }
  const cat = DEFAULT_CATEGORIES.find(c=>c.id===catId);
  return (cat && cat.tone) || 'classic';
}

/* Real, royalty-free luxury cake photography (Pexels). Several photos per
   flavour tone where available, so cakes sharing a flavour family still get
   different photos from one another instead of all repeating the same shot. */
const PHOTO_POOL = {
  classic:    ['2147868'],
  signature:  ['34180404','29090620','369267','23384635'],
  premium:    ['29098354','20351331','35618231'],
  fresh:      ['3913295','3593430'],
  cheesecake: ['1126359'],
  royal:      ['13715795'],
  regular:    ['3593430','4110001','5729094'],
  chocolate:  ['2147868','369267'],
  redvelvet:  ['6133313'],
  caramel:    ['839220'],
  coffee:     ['2147857'],
  oreo:       ['2147868'],
  rainbow:    ['3913295','23384635'],
  nutty:      ['839220'],
  lavender:   ['36003102','10633531'],
};
function pexelsUrl(id, w){ return `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w||800}`; }
function photoForTone(toneId){
  const ids = PHOTO_POOL[toneId] || PHOTO_POOL.classic;
  return pexelsUrl(ids[0]);
}
/* Picks a specific photo for one cake: same tone family, but a different
   entry in the pool per cake name (hashed), so identical-flavour cakes don't
   all show the exact same photo. */
function photoForProduct(toneId, name){
  const ids = PHOTO_POOL[toneId] || PHOTO_POOL.classic;
  const idx = hashSeed(name) % ids.length;
  return pexelsUrl(ids[idx]);
}

function cakeSVG(toneId, detailed){
  const t = TONES[toneId] || TONES.classic;
  const toppingMarks = {
    cherry:   (cx)=>`<circle cx="${cx}" cy="40" r="8" fill="#8a1f2b"/><circle cx="${cx+18}" cy="46" r="6" fill="#8a1f2b"/>`,
    swirl:    (cx)=>`<path d="M${cx-22} 44c6-10 20-10 26 0s20 10 26 0" stroke="${t.accent}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    gold:     (cx)=>`<path d="M${cx} 30l4 10 10 1-8 7 3 10-9-6-9 6 3-10-8-7 10-1z" fill="${t.accent}"/>`,
    fruit:    (cx)=>`<circle cx="${cx-18}" cy="42" r="6" fill="#c94b4b"/><circle cx="${cx}" cy="36" r="6" fill="#e0a63a"/><circle cx="${cx+18}" cy="42" r="6" fill="#7a9c4a"/>`,
    cream:    (cx)=>`<path d="M${cx-24} 46c4-12 44-12 48 0" stroke="${t.accent}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    rose:     (cx)=>`<circle cx="${cx}" cy="40" r="10" fill="none" stroke="${t.accent}" stroke-width="3"/><circle cx="${cx}" cy="40" r="4" fill="${t.accent}"/>`,
    drizzle:  (cx)=>`<path d="M${cx-26} 40q6 10 12 0t12 0 12 0 12 0 12 0" stroke="${t.accent}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    bean:     (cx)=>`<ellipse cx="${cx-12}" cy="40" rx="6" ry="9" fill="${t.accent}"/><ellipse cx="${cx+12}" cy="42" rx="6" ry="9" fill="${t.accent}"/>`,
    stripe:   (cx)=>`<rect x="${cx-24}" y="34" width="48" height="5" fill="#c94b4b"/><rect x="${cx-24}" y="41" width="48" height="5" fill="#e0a63a"/><rect x="${cx-24}" y="48" width="48" height="5" fill="#7a9c4a"/>`,
    nut:      (cx)=>`<circle cx="${cx-14}" cy="40" r="5" fill="${t.accent}"/><circle cx="${cx+2}" cy="36" r="5" fill="${t.accent}"/><circle cx="${cx+16}" cy="42" r="5" fill="${t.accent}"/>`,
  };
  const opShell = detailed ? 0.16 : 0.22;

  // Wide canvas for hero/banner slots so the cake sits centred with room to
  // breathe on both sides, instead of a near-square crop being stretched
  // and cropped top/bottom on a wide frame.
  const vbW = detailed ? 400 : 200;
  const cx = vbW / 2;
  const markFn = toppingMarks[t.top] || toppingMarks.cherry;
  const glow = detailed
    ? `<ellipse cx="${cx}" cy="108" rx="150" ry="120" fill="rgba(255,255,255,0.05)"/>`
    : '';

  return `<svg viewBox="0 0 ${vbW} 220" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustrated cake">
    <rect width="${vbW}" height="220" fill="${t.base}"/>
    ${glow}
    <ellipse cx="${cx}" cy="196" rx="82" ry="14" fill="rgba(0,0,0,0.18)"/>
    <path d="M${cx-72} 150h144v28c0 10-8 18-18 18h-108c-10 0-18-8-18-18v-28z" fill="rgba(255,255,255,${opShell})" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
    <path d="M${cx-60} 150c6-14 6-24 0-36h120c-6 12-6 22 0 36h-120z" fill="rgba(255,255,255,${opShell+0.05})" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
    <path d="M${cx-48} 114c5-12 5-20 0-30h96c-5 10-5 18 0 30h-96z" fill="rgba(255,255,255,${opShell+0.1})" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
    <path d="M${cx-36} 84c4-10 4-16 0-24h72c-4 8-4 14 0 24h-72z" fill="rgba(255,255,255,${opShell+0.16})" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
    ${markFn(cx)}
  </svg>`;
}

/* Deterministic small hash so each cake name maps to a consistent, unique
   colour nudge — every cake looks visually distinct, even ones sharing a
   flavour family, without needing a unique photo per item. */
function hashSeed(str){
  let h = 0;
  for (let i=0; i<str.length; i++){ h = (h*31 + str.charCodeAt(i)) >>> 0; }
  return h;
}
function variantFilterFor(name){
  const h = hashSeed(name);
  const hue = (h % 41) - 20;        // -20..+20 deg
  const sat = 92 + (h % 20);        // 92%..112%
  const light = 96 + (h % 10);      // 96%..106%
  return `hue-rotate(${hue}deg) saturate(${sat}%) brightness(${light}%)`;
}

function photoSlot(url, toneId, extraClass, detailed, variantName, eager){
  const filterStyle = variantName ? ` style="filter:${variantFilterFor(variantName)}"` : '';
  const loadingAttrs = eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  return `<div class="photo-slot ${extraClass||''}" data-tone="${toneId}">
    <div class="photo-fallback"${filterStyle}>${cakeSVG(toneId, detailed)}</div>
    <img src="${esc(url)}" alt="" ${loadingAttrs} onerror="this.style.display='none'">
  </div>`;
}

/* ============================================================
   STATE
   ============================================================ */
function defaultState(){
  const categories = DEFAULT_CATEGORIES.map(c => ({...c}));
  const products = {};
  Object.keys(DEFAULT_PRODUCTS).forEach(k => products[k] = DEFAULT_PRODUCTS[k].map(p => ({...p, t:[...p.t], group: DEFAULT_LEAD_GROUPS[p.n] || ''})));
  return { version:0, categories, products, bakeroomImage: BAKEROOM_IMAGE_DEFAULT, gallery:[...GALLERY_IMAGES], galleryIds:[] };
}
function normalizeMenu(m){
  const menu = { version:0, bakeroomImage: BAKEROOM_IMAGE_DEFAULT, gallery:[], galleryIds:[], ...m };
  menu.categories = (menu.categories || []).map(c => ({...c}));
  menu.products = menu.products || {};
  menu.categories.forEach(c => { if (!Array.isArray(menu.products[c.id])) menu.products[c.id] = []; });
  Object.keys(menu.products).forEach(k => menu.products[k].forEach(it => { it.available = it.available !== false; it.desc = it.desc || ''; it.group = it.group || ''; }));
  if (!Array.isArray(menu.gallery)) menu.gallery = [];
  if (!Array.isArray(menu.galleryIds)) menu.galleryIds = [];
  menu.orderForm = mergeOrderForm(menu.orderForm);
  if (!Array.isArray(menu.addons)) menu.addons = DEFAULT_ADDONS.map(a => ({...a}));
  return menu;
}
function readMenuCache(){
  try{
    const c = JSON.parse(localStorage.getItem(MENU_CACHE_KEY));
    if (c && Array.isArray(c.categories) && c.categories.length && c.products) return c;
  }catch(e){}
  return null;
}
function writeMenuCache(menu){
  try{ localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(menu)); }catch(e){ /* cache only; never required */ }
}

let STATE = normalizeMenu(readMenuCache() || defaultState());
let ADMIN_TOKEN = null;
let menuEpoch = 0; // bumps whenever new menu data is applied, so a slow background refresh can't overwrite a newer save

function applyMenu(menu){
  menuEpoch++;
  STATE = normalizeMenu(menu);
  writeMenuCache(STATE);
  if (!tabCats().some(c => c.id === currentCatId) && tabCats().length) currentCatId = tabCats()[0].id;
  try{ czOnMenu(); }catch(_){}
  renderSlides();
  renderTabs();
  renderAllPanels();
  renderGallery();
  applyTexts(STATE.orderForm.texts);
}
// Same as applyMenu but leaves the page as it is (used while staff are typing in a description box).
function applyMenuQuiet(menu){
  menuEpoch++;
  STATE = normalizeMenu(menu);
  writeMenuCache(STATE);
}
/* Staff-editable wording: elements carry data-t="key" (text) or data-tp="key" (placeholder). */
function applyTexts(texts){
  document.querySelectorAll('[data-t]').forEach(el => { const v = texts[el.dataset.t]; if (v) el.textContent = v; });
  document.querySelectorAll('[data-tp]').forEach(el => { const v = texts[el.dataset.tp]; if (v) el.placeholder = v; });
}

let refreshInFlight = null;
function refreshMenu(force){
  if (refreshInFlight) return refreshInFlight;
  const startedAtEpoch = menuEpoch;
  refreshInFlight = (async ()=>{
    try{
      const remote = await apiFetch('/menu');
      if (!remote || !Array.isArray(remote.categories) || !remote.products) throw new ApiError('Unexpected menu response', 500);
      BACKEND_AVAILABLE = true;
      const typing = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('desc-box');
      if (force || (startedAtEpoch === menuEpoch && remote.version !== STATE.version && !typing)) applyMenu(remote);
      return true;
    }catch(err){
      BACKEND_AVAILABLE = false;
      return false;
    }finally{ refreshInFlight = null; }
  })();
  return refreshInFlight;
}

async function initState(){
  // Paint instantly from the last server copy (or bundled defaults) — the splash screen is
  // still covering the page — then fetch the live menu and swap it in.
  renderSlides();
  renderTabs();
  renderAllPanels();
  renderGallery();
  applyTexts(STATE.orderForm.texts);
  startAutoplay();

  for (let attempt = 0; attempt < 4; attempt++){
    if (await refreshMenu(false)) break;
    await new Promise(r => setTimeout(r, 3000 * (attempt + 1))); // hosts can take a few seconds to wake up
  }

  openCakeFromUrl();
  // Keep every open device in step: poll gently, and re-check whenever the tab/app comes back.
  setInterval(()=>{ if (!document.hidden) refreshMenu(false); }, 30000);
  document.addEventListener('visibilitychange', ()=>{ if (!document.hidden) refreshMenu(false); });
  window.addEventListener('online', ()=>refreshMenu(false));
}

let ADMIN_ON = false;
let currentCatId = 'classic';

/* ============================================================
   SPLASH
   ============================================================ */
const splash = document.getElementById('splash');
function closeSplash(){ splash.classList.add('hide'); document.body.classList.remove('no-scroll'); }
document.body.classList.add('no-scroll');
splash.addEventListener('click', closeSplash);
splash.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') closeSplash(); });
setTimeout(closeSplash, 3800);

/* ============================================================
   HEADER / NAV
   ============================================================ */
document.getElementById('brandHome').addEventListener('click', () => window.scrollTo({top:0, behavior:'smooth'}));
const menuToggle = document.getElementById('menuToggle');
const mobileNav = document.getElementById('mobileNav');
menuToggle.addEventListener('click', ()=>{
  const isOpen = mobileNav.classList.toggle('open');
  menuToggle.setAttribute('aria-expanded', isOpen);
});
document.querySelectorAll('.mobile-nav a').forEach(a=>a.addEventListener('click', ()=>{
  mobileNav.classList.remove('open');
  menuToggle.setAttribute('aria-expanded', false);
}));

/* Header starts transparent over the hero photo, then turns solid once the
   page scrolls past it — no more solid white bar sitting above the hero. */
const siteHeader = document.querySelector('.site-header');
function updateHeaderScrollState(){
  siteHeader.classList.toggle('scrolled', window.scrollY > 40);
}
window.addEventListener('scroll', updateHeaderScrollState, {passive:true});
updateHeaderScrollState();

/* ============================================================
   HERO SLIDESHOW
   ============================================================ */
const slidesRoot = document.getElementById('slidesRoot');
const dotsRoot = document.getElementById('heroDots');
let current = 0;
let autoplayTimer;

function editIconSvg(){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>'; }
function trashIconSvg(){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>'; }
function imgIconSvg(){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5.5-5.5L9 17"/></svg>'; }
function whatsappIconSvg(){ return '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M16.004 3C9.377 3 4 8.373 4 15c0 2.34.66 4.523 1.804 6.383L4 29l7.86-1.77A11.94 11.94 0 0 0 16.004 27C22.63 27 28 21.627 28 15S22.63 3 16.004 3zm0 21.8a9.76 9.76 0 0 1-4.98-1.36l-.357-.212-4.66 1.05 1.02-4.54-.233-.372A9.74 9.74 0 0 1 5.2 15c0-5.958 4.846-10.8 10.804-10.8S26.8 9.042 26.8 15 21.962 24.8 16.004 24.8zm5.55-7.98c-.303-.152-1.796-.886-2.075-.987-.278-.102-.48-.152-.683.152-.202.303-.784.987-.962 1.19-.177.203-.354.228-.657.076-.303-.152-1.28-.472-2.438-1.505-.902-.804-1.51-1.797-1.688-2.1-.177-.303-.019-.467.133-.618.137-.136.303-.354.455-.53.152-.178.202-.304.303-.507.101-.203.05-.38-.025-.531-.076-.152-.683-1.646-.936-2.253-.246-.591-.497-.511-.683-.52l-.582-.01c-.202 0-.531.076-.809.38-.278.303-1.06 1.036-1.06 2.528s1.086 2.933 1.238 3.136c.152.202 2.137 3.26 5.178 4.573.723.312 1.287.499 1.727.638.726.231 1.386.198 1.908.12.582-.087 1.796-.734 2.05-1.443.253-.708.253-1.316.177-1.443-.075-.127-.278-.203-.581-.355z"/></svg>'; }

function renderSlides(){
  slidesRoot.innerHTML = '';
  dotsRoot.innerHTML = '';
  const slideCats = topCats();
  if (current >= slideCats.length) current = 0;
  slideCats.forEach((cat, i)=>{
    const slide = document.createElement('div');
    slide.className = 'slide' + (i===current ? ' active' : '');
    slide.dataset.index = i;
    slide.innerHTML = `
      ${photoSlot(cat.image, cat.tone || assignTone(cat.id, cat.name), '', true, null, i===current)}
      <div class="slide-scrim"></div>
      <div class="slide-edit-controls">
        <button class="icon-btn" data-action="edit-slide" data-cat="${cat.id}" title="Edit slide text/photo">${editIconSvg()}</button>
      </div>
      <div class="slide-content">
        <div class="slide-copy">
          <span class="slide-eyebrow">COLLECTION ${String(i+1).padStart(2,'0')} / 0${slideCats.length}</span>
          <h1 class="slide-title">${esc(cat.name)}</h1>
          <p class="slide-tagline">&ldquo;${esc(cat.tagline)}&rdquo;</p>
          <p class="slide-desc">${esc(cat.desc)}</p>
          <div class="slide-actions">
            <button class="btn gold slide-cta" data-cat="${esc(cat.id)}">View ${esc(cat.name)}</button>
          </div>
        </div>
      </div>
    `;
    slidesRoot.appendChild(slide);

    const dot = document.createElement('button');
    dot.className = 'hero-dot' + (i===current ? ' active' : '');
    dot.setAttribute('aria-label', 'Go to ' + cat.name);
    dot.dataset.index = i;
    dotsRoot.appendChild(dot);
  });
}

function goToSlide(i){
  const slideEls = document.querySelectorAll('.slide');
  const dotEls = document.querySelectorAll('.hero-dot');
  if (!slideEls.length) return;
  slideEls[current].classList.remove('active');
  dotEls[current].classList.remove('active');
  current = (i + slideEls.length) % slideEls.length;
  slideEls[current].classList.add('active');
  dotEls[current].classList.add('active');
}
function nextSlide(){ goToSlide(current+1); }
function prevSlide(){ goToSlide(current-1); }
function startAutoplay(){ clearInterval(autoplayTimer); autoplayTimer = setInterval(nextSlide, 6000); }

document.getElementById('nextSlide').addEventListener('click', ()=>{ nextSlide(); startAutoplay(); });
document.getElementById('prevSlide').addEventListener('click', ()=>{ prevSlide(); startAutoplay(); });

const heroSection = document.getElementById('heroSlider');
let touchStartX = 0;
heroSection.addEventListener('touchstart', e=>{ touchStartX = e.touches[0].clientX; }, {passive:true});
heroSection.addEventListener('touchend', e=>{
  const dx = e.changedTouches[0].clientX - touchStartX;
  if (Math.abs(dx) > 40){ dx < 0 ? nextSlide() : prevSlide(); startAutoplay(); }
}, {passive:true});

slidesRoot.addEventListener('click', e=>{
  const cta = e.target.closest('.slide-cta');
  const editBtn = e.target.closest('[data-action="edit-slide"]');
  if (editBtn){ openSlideModal(editBtn.dataset.cat); return; }
  if (cta){
    if (cta.dataset.cat === 'customized') document.getElementById('customized').scrollIntoView({behavior:'smooth'});
    else { selectCategory(cta.dataset.cat); document.getElementById('menu').scrollIntoView({behavior:'smooth'}); }
  }
});
dotsRoot.addEventListener('click', e=>{
  const d = e.target.closest('.hero-dot');
  if (!d) return;
  goToSlide(parseInt(d.dataset.index));
  startAutoplay();
});

/* ============================================================
   MENU TABS + PRODUCT LIST
   ============================================================ */
const tabsRoot = document.getElementById('tabs');
const panelRoot = document.getElementById('tabPanel');
const customRoot = document.getElementById('customRoot');
let customSubId = '';
function bindPanels(type, fn){ panelRoot.addEventListener(type, fn); customRoot.addEventListener(type, fn); }

const topCats = () => STATE.categories.filter(c => !c.parent);
const tabCats = () => STATE.categories.filter(c => !c.parent);   // Customized Cake is both a collection tab and its own section below the menu
const subCats = id => STATE.categories.filter(c => c.parent === id);
let currentSubId = '';
function currency(n){ return '₹' + Number(n).toLocaleString('en-IN'); }

function renderTabs(){
  tabsRoot.innerHTML = '';
  tabCats().forEach(cat=>{
    const tab = document.createElement('button');
    tab.className = 'tab' + (cat.id === currentCatId ? ' active' : '');
    tab.textContent = cat.name;
    tab.dataset.cat = cat.id;
    tab.setAttribute('role','tab');
    tabsRoot.appendChild(tab);
  });
}

function productTagsHtml(item){
  return `<div class="product-tags">${(item.t || []).map(tag => {
    const parts = tag.split(/(₹[\d,]+)/);
    return `<span class="tag">${esc(parts[0])}${parts[1] ? '<b>'+esc(parts[1])+'</b>' : ''}</span>`;
  }).join('')}</div>`;
}
/* Staff: the cake's prices as number boxes right on its card (they save as soon as you leave a box). */
function priceEditHtml(item, catId, idx){
  const used = splitTags(item.t).used;
  const v = k => used[k] ? used[k].value : '';
  const f = (key, label, val, ph) => `<label class="pe-f"><span>${label}</span><input type="number" min="0" step="any" data-pe="${key}" value="${esc(val)}"${ph ? ` placeholder="${esc(ph)}"` : ''}></label>`;
  const opts = ['<option value="">No note</option>'].concat(STATE.orderForm.groups.map(g => `<option value="${esc(g.id)}"${item.group === g.id ? ' selected' : ''}>${esc(g.name)}</option>`)).join('');
  return `<div class="price-edit edit-affordance" data-cat="${catId}" data-idx="${idx}">
    <div class="pe-grid">
      ${f('p', 'Price per kg (₹)', item.p)}
      ${f('eggFree', 'Egg-free (₹)', v('eggFree'), 'default')}
      ${f('twoLayer', '2 Layer /kg (₹)', v('twoLayer'), 'not offered')}
      ${f('tier', 'Tier /kg (₹)', v('tier'), 'not offered')}
      ${f('small', 'Small cake (₹)', v('small'), 'not offered')}
      ${f('mini', 'Mini cake (₹)', v('mini'), 'not offered')}
    </div>
    <p class="pe-hint">Empty box = not offered. Egg-free: 0 = included, empty = use the default from Order form &amp; add-ons.</p>
    <label class="pe-group"><span>Order notice</span><select class="group-sel" data-cat="${catId}" data-idx="${idx}" aria-label="Order notice for ${esc(item.n)}">${opts}</select></label>
  </div>`;
}
function cakeCardHtml(item, catId, idx){
  const tone = assignTone(catId, item.n);
  const stock = item.stock == null ? null : Number(item.stock), soldOut = stock === 0;
  const off = item.available === false || soldOut;
  return `
    <div class="product-card fade-in${off ? ' is-off' : ''}" data-cat="${catId}" data-idx="${idx}">
      ${item.img
        ? photoSlot(item.img, tone, 'product-thumb', false, item.n)
        : `<label class="photo-add edit-affordance" title="Add a photo for this cake"><input type="file" accept="image/*" data-action="add-photo" data-cat="${catId}" data-idx="${idx}" aria-label="Add a photo for ${esc(item.n)}"><span>+<br>Photo</span></label>`}
      <div class="product-body">
        <div class="product-top">
          <span class="product-name">${esc(item.n)}</span>
          <span class="product-go" aria-hidden="true">&rsaquo;</span>
        </div>
        ${soldOut && item.available !== false ? '<span class="off-badge">Sold out</span>' : (off ? '<span class="off-badge">Currently unavailable</span>' : '')}
        ${stock != null && stock > 0 && stock <= 5 ? `<span class="left-badge">Only ${stock} left</span>` : ''}
        ${item.desc ? `<p class="product-desc">${esc(item.desc)}</p>` : ''}
        <div class="desc-wrap edit-affordance"><textarea class="desc-box" data-cat="${catId}" data-idx="${idx}" maxlength="400" rows="2" placeholder="Add a description for this cake…" aria-label="Description for ${esc(item.n)}">${esc(item.desc)}</textarea></div>
        ${priceEditHtml(item, catId, idx)}
        <div class="product-action-row">
          <button class="icon-btn edit-affordance" data-action="edit-product" data-cat="${catId}" data-idx="${idx}" title="Edit cake">${editIconSvg()}</button>
          <button class="icon-btn edit-affordance" data-action="delete-product" data-cat="${catId}" data-idx="${idx}" title="Delete cake">${trashIconSvg()}</button>
        </div>
      </div>
    </div>`;
}
function panelHtml(top, subSel){
  const catId = top.id;
  const subs = subCats(catId);
  const isParent = subs.length > 0 || catId === 'customized';
  if (subSel && !subs.some(s => s.id === subSel)) subSel = '';
  const cat = subSel ? subs.find(s => s.id === subSel) : top;
  const viewId = cat.id;
  const items = STATE.products[viewId] || [];
  const showSubList = isParent && !subSel;
  const headBtns = showSubList
    ? `<button class="btn small ghost" data-action="edit-slide" data-cat="${catId}">Edit collection text</button>
       <button class="btn small ghost" data-action="edit-cat-image" data-cat="${catId}">Change photo</button>
       <button class="btn small gold" data-action="add-sub" data-cat="${catId}">+ Add Subcategory</button>`
    : `<button class="btn small ghost" data-action="edit-slide" data-cat="${viewId}">Edit collection text</button>
       <button class="btn small ghost" data-action="edit-cat-image" data-cat="${viewId}">Change photo</button>
       ${subSel ? `<button class="btn small ghost" data-action="edit-sub" data-cat="${viewId}">Rename</button><button class="btn small ghost" data-action="delete-sub" data-cat="${viewId}">Delete subcategory</button>` : '<button class="btn small ghost" data-action="edit-notices">Order notices</button>'}
       <button class="btn small gold" data-action="add-product" data-cat="${viewId}">+ Add New Cake</button>`;
  const body = showSubList
    ? `<div class="sub-grid">${subs.map(sc => `
        <div class="sub-card" role="button" tabindex="0" data-action="open-sub" data-sub="${esc(sc.id)}">
          ${photoSlot(sc.image, sc.tone || assignTone(sc.id, sc.name), 'sub-thumb', false, sc.name)}
          <div class="sub-body"><h4>${esc(sc.name)}</h4>
            <div class="sub-edit edit-affordance"><button class="icon-btn" data-action="edit-sub" data-cat="${esc(sc.id)}" title="Rename">${editIconSvg()}</button><button class="icon-btn" data-action="delete-sub" data-cat="${esc(sc.id)}" title="Delete">${trashIconSvg()}</button></div>
            <span class="sub-go" aria-hidden="true">&rarr;</span></div>
        </div>`).join('') || '<p class="empty-note">No subcategories yet.</p>'}</div>`
    : `<div class="product-grid">${items.map((it, idx) => cakeCardHtml(it, viewId, idx)).join('') || '<p class="empty-note">No cakes listed here yet.</p>'}</div>`;
  return `
    <div class="tab-panel-head fade-in">
      ${photoSlot(cat.image, cat.tone || assignTone(viewId, cat.name), 'tab-panel-img', true)}
      <div class="tab-panel-text">
        ${subSel ? `<button class="btn small ghost back-btn" data-action="back-sub">&larr; ${esc(top.name)}</button>` : ''}
        <span class="count-pill">${showSubList ? subs.length + ' categor' + (subs.length !== 1 ? 'ies' : 'y') : items.length + ' cake' + (items.length !== 1 ? 's' : '')}</span>
        <h3 class="cat-name">${esc(cat.name)}</h3>
        <span class="cat-tag">&ldquo;${esc(cat.tagline)}&rdquo;</span>
        <p class="cat-desc">${esc(cat.desc)}</p>
        <div class="panel-edit-row edit-affordance">${headBtns}</div>
      </div>
    </div>
    ${body}`;
}


function renderPanel(catId){
  const top = STATE.categories.find(c => c.id === catId) || tabCats()[0];
  if (!top) return;
  currentCatId = top.id;
  if (currentSubId && !subCats(top.id).some(s => s.id === currentSubId)) currentSubId = '';
  panelRoot.innerHTML = panelHtml(top, currentSubId);
}
function customHtml(top, subSel){
  const subs = subCats(top.id);
  if (subSel && !subs.some(s => s.id === subSel)) subSel = '';
  const sub = subs.find(s => s.id === subSel);
  if (!sub){
    return `
      <div class="cz-hero">
        <span class="cz-hero-eyebrow">${esc(top.name)}</span>
        <h2>${esc(top.tagline)}</h2>
        <p>${esc(top.desc)}</p>
        <button type="button" class="cz-hero-btn" data-action="custom-enquire"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2a8.8 8.8 0 0 0-7.6 13.2L3.2 20.8l4.5-1.2A8.8 8.8 0 1 0 12 3.2z"/><path d="M9 8.2c-.4.5-.5 1.3.1 2.2.9 1.5 2.2 2.6 3.8 3.1.9.3 1.6-.1 1.9-.8l-1.5-.9-.7.6c-.9-.4-1.6-1-2.1-1.9l.6-.7-.8-1.5z"/></svg> Enquire on WhatsApp</button>
        <div class="panel-edit-row edit-affordance"><button class="btn small ghost" data-action="edit-slide" data-cat="${esc(top.id)}">Edit text</button><button class="btn small gold" data-action="add-sub" data-cat="${esc(top.id)}">+ Add Subcategory</button></div>
      </div>
      <div class="cz-subhead"><h3>Choose an occasion</h3><p>Tap a category to see the cakes we make.</p></div>
      <div class="sub-grid">${subs.map(sc => `
        <div class="sub-card" role="button" tabindex="0" data-action="open-sub" data-sub="${esc(sc.id)}">
          ${photoSlot(sc.image, sc.tone || assignTone(sc.id, sc.name), 'sub-thumb', false, sc.name)}
          <div class="sub-body"><h4>${esc(sc.name)}</h4>
            <div class="sub-edit edit-affordance"><button class="icon-btn" data-action="edit-sub" data-cat="${esc(sc.id)}" title="Rename">${editIconSvg()}</button><button class="icon-btn" data-action="delete-sub" data-cat="${esc(sc.id)}" title="Delete">${trashIconSvg()}</button></div>
            <span class="sub-go" aria-hidden="true">&rarr;</span></div>
        </div>`).join('') || '<p class="empty-note">No categories yet.</p>'}</div>`;
  }
  const items = STATE.products[sub.id] || [];
  return `
    <div class="cz-hero">
      <button type="button" class="cz-back" data-action="back-sub">&larr; ${esc(top.name)}</button>
      <span class="cz-hero-eyebrow">${items.length} cake${items.length !== 1 ? 's' : ''}</span>
      <h2>${esc(sub.name)}</h2>
      ${sub.tagline ? `<p>${esc(sub.tagline)}</p>` : ''}
      <div class="panel-edit-row edit-affordance"><button class="btn small ghost" data-action="edit-sub" data-cat="${esc(sub.id)}">Rename</button><button class="btn small ghost" data-action="edit-cat-image" data-cat="${esc(sub.id)}">Change photo</button><button class="btn small ghost" data-action="delete-sub" data-cat="${esc(sub.id)}">Delete subcategory</button><button class="btn small gold" data-action="add-product" data-cat="${esc(sub.id)}">+ Add New Cake</button></div>
    </div>
    <div class="product-grid">${items.map((it, idx) => cakeCardHtml(it, sub.id, idx)).join('') || '<p class="empty-note">No cakes listed here yet.</p>'}</div>`;
}
function renderCustom(){
  const sec = document.getElementById('customized');
  const top = STATE.categories.find(c => c.id === 'customized');
  if (!top){ sec.hidden = true; customRoot.innerHTML = ''; return; }
  sec.hidden = false;
  if (customSubId && !subCats('customized').some(s => s.id === customSubId)) customSubId = '';
  customRoot.innerHTML = customHtml(top, customSubId);
}
function enquireCustomGeneral(){
  sendWhatsappEnquiry("Hi Biscotti! I'd like to enquire about a customized cake.\n\nPlease let me know the options and the price. Thank you!", null);
  toast('Opening WhatsApp\u2026');
}
function renderAllPanels(){ renderPanel(currentCatId); renderCustom(); }

function selectCategory(catId){
  currentCatId = catId;
  currentSubId = '';
  renderTabs();
  renderPanel(catId);
}

tabsRoot.addEventListener('click', e=>{
  const tab = e.target.closest('.tab');
  if (!tab) return;
  selectCategory(tab.dataset.cat);
});

bindPanels('click', e=>{
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'edit-product') openProductModal(btn.dataset.cat, parseInt(btn.dataset.idx));
  if (action === 'add-product') openProductModal(btn.dataset.cat, null);
  if (action === 'delete-product') deleteProduct(btn.dataset.cat, parseInt(btn.dataset.idx));
  if (action === 'edit-slide') openSlideModal(btn.dataset.cat);
  if (action === 'edit-cat-image') openCatImageModal(btn.dataset.cat);
  if (action === 'enquire-product') enquireProduct(btn.dataset.cat, parseInt(btn.dataset.idx));
});

/* Staff: availability switch (saves at once, like the reference) and the description box (saves when you leave it). */
bindPanels('change', async e=>{
  const sw = e.target.closest('[data-action="toggle-available"]');
  if (sw){
    const item = STATE.products[sw.dataset.cat][parseInt(sw.dataset.idx)];
    if (!item || !item.id){ toast('The menu is still loading from the server. Please try again in a moment.', 'warn'); renderAllPanels(); return; }
    const wantOn = sw.checked;
    try{
      const res = await adminFetch(`/products/${item.id}`, {method:'PATCH', body: JSON.stringify({available: wantOn})});
      applyMenu(res.menu);
      toast(wantOn ? 'Product enabled' : 'Product disabled');
    }catch(err){ saveFailed(err); renderAllPanels(); }   // put the switch back where the server has it
    return;
  }
  const pe = e.target.closest('[data-pe]');
  if (pe){ await savePriceEdit(pe.closest('.price-edit')); return; }
  const gs = e.target.closest('.group-sel');
  if (gs){
    const item = STATE.products[gs.dataset.cat][parseInt(gs.dataset.idx)];
    if (!item || !item.id){ toast('The menu is still loading from the server. Please try again in a moment.', 'warn'); return; }
    try{
      const res = await adminFetch(`/products/${item.id}`, {method:'PATCH', body: JSON.stringify({group: gs.value})});
      applyMenuQuiet(res.menu);
      toast('Order notice saved');
    }catch(err){ saveFailed(err); renderAllPanels(); }
    return;
  }
  const ph = e.target.closest('[data-action="add-photo"]');
  if (ph){
    const file = ph.files && ph.files[0];
    const item = STATE.products[ph.dataset.cat][parseInt(ph.dataset.idx)];
    if (!file) return;
    if (!item || !item.id){ toast('The menu is still loading from the server. Please try again in a moment.', 'warn'); ph.value = ''; return; }
    try{
      toast('Uploading photo…', null, 2500);
      const img = await fileToDataUrl(file);
      const res = await adminFetch(`/products/${item.id}`, {method:'PUT', body: JSON.stringify({ n:item.n, p:item.p, t:item.t, group:item.group, img })});
      applyMenu(res.menu);
      toast('Photo added — visible on every device.');
    }catch(err){ saveFailed(err); ph.value = ''; }
    return;
  }
  const box = e.target.closest('.desc-box');
  if (box){
    const item = STATE.products[box.dataset.cat][parseInt(box.dataset.idx)];
    if (!item || !item.id) return;
    const text = box.value.trim();
    if (text === (item.desc || '')) return;
    try{
      const res = await adminFetch(`/products/${item.id}`, {method:'PATCH', body: JSON.stringify({desc: text})});
      applyMenuQuiet(res.menu);   // no re-draw: the staff member may be moving on to the next box
      toast('Description saved');
    }catch(err){ saveFailed(err); }
  }
});

/* Cake details open in their own page (new tab): the same site, loaded with ?cake=<category>~<cake id>. */
let CAKE_PAGE = null;
(function(){
  const m = /[?&]cake=([^&]+)/.exec(location.search);
  if (m){ CAKE_PAGE = decodeURIComponent(m[1]); document.body.classList.add('cake-page'); }
})();
function openCakeFromUrl(){
  if (!CAKE_PAGE || cz) return;
  const [cat, id] = CAKE_PAGE.split('~');
  const idx = (STATE.products[cat] || []).findIndex(p => String(p.id) === id);
  const ccat = STATE.categories.find(c => c.id === cat);
  if (idx >= 0 && ccat && (ccat.parent === 'customized' || ccat.id === 'customized')){ location.replace(location.pathname + '#menu'); return; }
  if (idx >= 0){
    const it = STATE.products[cat][idx];
    if (it.img) document.documentElement.style.setProperty('--cake-bg', `url("${it.img}")`);
    openCustomise(cat, idx);
  }
}
function leaveCakePage(){ window.close(); setTimeout(() => { location.href = location.pathname + '#menu'; }, 200); }
/* Customized cakes skip the order form: one tap opens WhatsApp with the cake name and its photo link. */
function sendCustomizedEnquiry(cat, item){
  const parent = STATE.categories.find(c => c.id === cat.parent);
  const lines = [
    "Hi Biscotti! I'd like to enquire about a customized cake.", '',
    `Category: ${[parent && parent.name, cat.name].filter(Boolean).join(' > ')}`,
    `Cake: ${item.n}`, '',
    'Please let me know the price and availability. Thank you!'
  ];
  sendWhatsappEnquiry(lines.join('\n'), item.img || cat.image);
  toast('Opening WhatsApp\u2026');
}
/* Tapping a customized cake shows its photo in a card, with the WhatsApp enquiry button underneath. */
let custCur = null;
function enquireCustomized(cat, item){
  custCur = { cat, item };
  const parent = STATE.categories.find(c => c.id === cat.parent);
  const dlg = document.getElementById('custDialog');
  document.getElementById('custImg').innerHTML = photoSlot(item.img || cat.image, 'signature', '', false, item.n, true);
  document.getElementById('custCat').textContent = [parent && parent.name, cat.name].filter(Boolean).join(' › ');
  document.getElementById('custName').textContent = item.n;
  openModal(dlg);
}
document.getElementById('custDialog').addEventListener('click', e => {
  const dlg = document.getElementById('custDialog');
  if (e.target === dlg || e.target.closest('#custClose')) return closeModal(dlg);
  if (e.target.closest('#custGo') && custCur){ sendCustomizedEnquiry(custCur.cat, custCur.item); closeModal(dlg); }
});
let INLINE_PAGE = false, INLINE_Y = 0;
function openCakeInline(catId, idx){
  const item = (STATE.products[catId] || [])[idx];
  INLINE_Y = window.scrollY; INLINE_PAGE = true;
  document.documentElement.classList.add('cake-page');
  const bg = item && (item.img || (STATE.categories.find(c => c.id === catId) || {}).image);
  if (bg) document.documentElement.style.setProperty('--cake-bg', `url("${bg}")`);
  openCustomise(catId, idx);
}
function openCakePage(catId, idx){
  const item = (STATE.products[catId] || [])[idx];
  if (!item) return;
  if (item.available === false){ toast('Sorry, this cake is currently unavailable.', 'warn'); return; }
  const ccat = STATE.categories.find(c => c.id === catId);
  if (ccat && (ccat.parent === 'customized' || ccat.id === 'customized')) return enquireCustomized(ccat, item);
  if (location.protocol === 'file:' || window.__BISCOTTI_PREVIEW) return openCakeInline(catId, idx);
  const w = window.open(`${location.pathname}?cake=${encodeURIComponent(catId + '~' + (item.id != null ? item.id : ''))}`, '_blank');
  if (!w) openCustomise(catId, idx);   // pop-up blocked: fall back to the on-page form
}
bindPanels('click', e=>{
  const act = e.target.closest('[data-action]');
  const a = act && act.dataset.action;
  const isCustom = e.currentTarget === customRoot;
  if (a === 'custom-enquire') return enquireCustomGeneral();
  if (a === 'open-sub'){ if (isCustom){ customSubId = act.dataset.sub; renderCustom(); } else { currentSubId = act.dataset.sub; renderPanel(currentCatId); } return; }
  if (a === 'back-sub'){ if (isCustom){ customSubId = ''; renderCustom(); } else { currentSubId = ''; renderPanel(currentCatId); } return; }
  if (a === 'add-sub') return openSubModal(act.dataset.cat, null);
  if (a === 'edit-sub') return openSubModal(null, act.dataset.cat);
  if (a === 'delete-sub') return deleteSub(act.dataset.cat);
  const card = e.target.closest('.product-card[data-cat]');
  if (card && !e.target.closest('.edit-affordance, button, input, select, textarea, label, a')) openCakePage(card.dataset.cat, parseInt(card.dataset.idx));
});
bindPanels('keydown', e=>{
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.sub-card')){ e.preventDefault(); e.target.click(); }
});

/* ---- staff: add / rename / delete subcategories ---- */
const subModal = document.getElementById('subModal'), subForm = document.getElementById('subForm');
let subEdit = null;   // { parent } when adding, { id } when renaming
function openSubModal(parentId, id){
  subEdit = id ? { id } : { parent: parentId };
  const c = id ? STATE.categories.find(x => x.id === id) : null;
  document.getElementById('subTitle').textContent = c ? 'Rename subcategory' : 'Add subcategory';
  document.getElementById('subName').value = c ? c.name : '';
  document.getElementById('subTagline').value = c ? c.tagline : '';
  document.getElementById('subImage').value = '';
  openModal(subModal);
}
document.getElementById('subCancel').addEventListener('click', ()=>closeModal(subModal));
subModal.addEventListener('click', e=>{ if (e.target === subModal) closeModal(subModal); });
subForm.addEventListener('submit', async e=>{
  e.preventDefault();
  const body = { name: document.getElementById('subName').value.trim(), tagline: document.getElementById('subTagline').value.trim() };
  const file = document.getElementById('subImage').files[0];
  const btn = subForm.querySelector('button[type="submit"]');
  await withBusy(btn, 'Saving…', async ()=>{
    try{
      if (file) body.image = await fileToDataUrl(file);
      const res = subEdit.id
        ? await adminFetch(`/categories/${subEdit.id}`, {method:'PUT', body: JSON.stringify(body)})
        : await adminFetch('/categories', {method:'POST', body: JSON.stringify({ ...body, parent: subEdit.parent })});
      applyMenu(res.menu); closeModal(subModal); toast('Saved — visible on every device.');
    }catch(err){ saveFailed(err); }
  });
});
async function deleteSub(id){
  const c = STATE.categories.find(x => x.id === id);
  if (!c || !confirm(`Delete "${c.name}" and all the cakes in it? This cannot be undone.`)) return;
  try{
    const res = await adminFetch(`/categories/${id}`, {method:'DELETE'});
    if (currentSubId === id) currentSubId = '';
    if (customSubId === id) customSubId = '';
    applyMenu(res.menu); toast('Deleted');
  }catch(err){ saveFailed(err); }
}

function enquireProduct(catId, idx){
  openCakePage(catId, idx); // menu cakes open their details page
}

/* Bake Room: no popup and no questions — the WhatsApp icon / button goes straight to WhatsApp. */
function enquireBakeroom(){
  sendWhatsappEnquiry("Hi Biscotti! I'd like to design a custom cake for an upcoming celebration. Could you help?",
    STATE.bakeroomImage || BAKEROOM_IMAGE_DEFAULT);
}


/**
 * Opens WhatsApp directly to the Biscotti number (8606994103) with the
 * enquiry pre-filled. WhatsApp's wa.me links can only pre-fill text, not
 * attach an actual image file — there's no web-based way to both open a
 * specific number AND hand over a real photo attachment at the same time
 * (the only way to attach a real file is the OS Share sheet, which can't
 * be pre-targeted to one number). So when the cake has a real, publicly
 * reachable photo URL, that link is included in the message text, which
 * WhatsApp will usually turn into a photo preview once opened; staff-
 * uploaded photos have no public URL, so there's nothing to link for those.
 */
/* WhatsApp's pre-filled link text is plain text. Its own bold syntax (*text*) would show literal
   asterisks in the message box until the message is sent, so "Eggfree" is written with Unicode
   bold letters instead: it looks bold immediately, and no asterisk ever appears.
   Cake / collection names are stripped of asterisks, and the percent-encoder also escapes
   ' ( ) ! ~ so the link survives WhatsApp's redirect intact. */
const waBold = text => Array.from(String(text)).map(ch => {
  const c = ch.codePointAt(0);
  if (c >= 65 && c <= 90)  return String.fromCodePoint(0x1D5D4 + c - 65);   // A–Z → 𝗔–𝗭
  if (c >= 97 && c <= 122) return String.fromCodePoint(0x1D5EE + c - 97);   // a–z → 𝗮–𝘇
  if (c >= 48 && c <= 57)  return String.fromCodePoint(0x1D7EC + c - 48);   // 0–9 → 𝟬–𝟵
  return ch;
}).join('');
const WA_BOLD_EGGFREE = waBold('Eggless');
const waPlain = text => String(text).replace(/\*+/g, '');
const waEncode = text => encodeURIComponent(text).replace(/[!'()*~]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/* A photo link that works for the person who receives the message: a full https:// address (PUBLIC_URL on the server, or this site's own address). */
function absUrl(src){
  if (!src || String(src).startsWith('data:')) return '';
  if (/^https?:\/\//i.test(src)) return src;
  const base = (STATE && STATE.publicUrl) || (/^https?:$/.test(location.protocol) ? location.origin : '');
  return base ? `${base}/${String(src).replace(/^\.?\/+/, '')}` : '';
}
function sendWhatsappEnquiry(msg, imgSrc, win){
  msg = msg.replace(/\*/g, ''); // never let an asterisk through
  const link = absUrl(imgSrc);
  if (link) msg += `\n\nCake photo:\n${link}`;
  const url = `https://wa.me/918606994103?text=${waEncode(msg)}`;
  if (win && !win.closed){ win.location.href = url; return; }   // a tab opened at the tap, so phones do not block it
  const w = window.open(url, '_blank', 'noopener');
  if (!w) location.href = url;
}

/* ============================================================
   ADMIN / STAFF LOGIN
   ============================================================ */
const loginModal = document.getElementById('loginModal');
const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');
const adminBar = document.getElementById('adminBar');

function openModal(el){ el.classList.add('open'); }
function closeModal(el){ el.classList.remove('open'); }

function openLoginModal(){
  loginError.classList.remove('show');
  document.getElementById('loginUsername').value='';
  document.getElementById('loginPassword').value='';
  openModal(loginModal);
}
/* Staff entrance: there is no link on the public site. Staff open the site's own /staff address
   (or /#staff) and the login box appears. Login, tokens and Staff Edit work exactly as before. */
const isStaffAddress = () => /^\/staff\/?$/.test(window.location.pathname) || window.location.hash === '#staff';
window.addEventListener('hashchange', () => { if (isStaffAddress() && !ADMIN_ON) openLoginModal(); });
document.getElementById('loginCancel').addEventListener('click', ()=>closeModal(loginModal));
loginModal.addEventListener('click', e=>{ if (e.target === loginModal) closeModal(loginModal); });

loginForm.addEventListener('submit', async e=>{
  e.preventDefault();
  loginError.classList.remove('show');
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  const btn = loginForm.querySelector('button[type="submit"]');

  await withBusy(btn, 'Logging in…', async ()=>{
    try{
      const res = await apiFetch('/staff/login', {
        method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username, password})
      });
      ADMIN_TOKEN = res.token;
      try{ sessionStorage.setItem(ADMIN_SESSION_KEY, res.token); }catch(e){}
      enterAdmin();
      if (res.usingDefaultPassword){
        toast('You are still using the default staff password. Please tap "Change password" in the staff bar and set your own.', 'warn', 10000);
      }
    }catch(err){
      loginError.textContent = err.message || 'Incorrect username or password. Please try again.';
      loginError.classList.add('show');
    }
  });
});

/* ---- forgot password: request a reset link by email ---- */
const forgotPasswordModal = document.getElementById('forgotPasswordModal');
const forgotPasswordForm = document.getElementById('forgotPasswordForm');
const forgotPasswordError = document.getElementById('forgotPasswordError');
const forgotPasswordSuccess = document.getElementById('forgotPasswordSuccess');

document.getElementById('forgotPasswordLink').addEventListener('click', ()=>{
  closeModal(loginModal);
  forgotPasswordError.classList.remove('show');
  forgotPasswordSuccess.classList.remove('show');
  forgotPasswordForm.reset();
  openModal(forgotPasswordModal);
});
document.getElementById('forgotPasswordCancel').addEventListener('click', ()=>closeModal(forgotPasswordModal));
forgotPasswordModal.addEventListener('click', e=>{ if (e.target === forgotPasswordModal) closeModal(forgotPasswordModal); });

const FP_SUCCESS_DEFAULT = forgotPasswordSuccess.textContent;
forgotPasswordForm.addEventListener('submit', async e=>{
  e.preventDefault();
  forgotPasswordError.classList.remove('show');
  forgotPasswordSuccess.classList.remove('show');
  forgotPasswordSuccess.textContent = FP_SUCCESS_DEFAULT;
  const email = document.getElementById('fpEmail').value.trim();
  const btn = forgotPasswordForm.querySelector('button[type="submit"]');

  await withBusy(btn, 'Sending…', async ()=>{
    try{
      const res = await apiFetch('/staff/forgot-password', {
        method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({email})
      });
      if (res.devResetUrl){
        // Local development only: the server never sends this in production.
        console.log('Dev mode (no SMTP configured) — reset link:', res.devResetUrl);
        forgotPasswordSuccess.textContent = `No email server is configured, so here is the reset link directly (local development only): ${res.devResetUrl}`;
      }
      forgotPasswordSuccess.classList.add('show');
    }catch(err){
      // Real problems (offline, rate-limited) are shown honestly; an unknown email is never revealed.
      forgotPasswordError.textContent = err.message || 'Something went wrong. Please try again.';
      forgotPasswordError.classList.add('show');
    }
  });
});

/* ---- reset password: opened automatically via ?resetToken=... in the URL ---- */
const resetPasswordModal = document.getElementById('resetPasswordModal');
const resetPasswordForm = document.getElementById('resetPasswordForm');
const resetPasswordError = document.getElementById('resetPasswordError');
let pendingResetToken = null;

(function checkForResetTokenInUrl(){
  const params = new URLSearchParams(window.location.search);
  const token = params.get('resetToken');
  if (!token) return;
  pendingResetToken = token;
  openModal(resetPasswordModal);
  // Clean the token out of the visible URL so it isn't sitting in the
  // address bar / browser history / any screenshot after this.
  params.delete('resetToken');
  const cleanUrl = window.location.pathname + (params.toString() ? `?${params}` : '') + window.location.hash;
  window.history.replaceState({}, '', cleanUrl);
})();

resetPasswordForm.addEventListener('submit', async e=>{
  e.preventDefault();
  resetPasswordError.classList.remove('show');
  const newPassword = document.getElementById('rpNewPassword').value;
  const confirmPassword = document.getElementById('rpConfirmPassword').value;

  if (newPassword !== confirmPassword){
    resetPasswordError.textContent = 'New password and confirmation do not match.';
    resetPasswordError.classList.add('show');
    return;
  }
  if (!pendingResetToken){
    resetPasswordError.textContent = 'Missing reset link details. Please use the link from your email again.';
    resetPasswordError.classList.add('show');
    return;
  }

  try{
    await apiFetch('/staff/reset-password', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ token: pendingResetToken, newPassword })
    });
    pendingResetToken = null;
    closeModal(resetPasswordModal);
    toast('Password reset. You can now log in with your new password.');
    openLoginModal();
  }catch(err){
    resetPasswordError.textContent = err.message || 'This reset link is invalid or has expired. Please request a new one.';
    resetPasswordError.classList.add('show');
  }
});

function authHeaders(){
  return ADMIN_TOKEN ? {'Content-Type':'application/json', 'Authorization':'Bearer ' + ADMIN_TOKEN} : {'Content-Type':'application/json'};
}

/* Every staff write goes through here: it attaches the login token and, if the
   session has expired, drops back to the login screen with a clear message. */
async function adminFetch(path, options={}){
  try{
    return await apiFetch(path, {...options, headers:{...authHeaders(), ...(options.headers || {})}}, 45000);
  }catch(err){
    if (err.status === 401 && ADMIN_ON){
      leaveAdmin();
      toast('Your staff session expired. Please log in again.', 'error', 6000);
      openLoginModal();
    }
    throw err;
  }
}

function enterAdmin(){
  ADMIN_ON = true;
  document.body.classList.add('admin-on');
  adminBar.classList.add('on');
  closeModal(loginModal);
  renderAllPanels();
  refreshMenu(true); // make sure staff edit exactly what the server holds right now
}

function leaveAdmin(){
  ADMIN_ON = false;
  ADMIN_TOKEN = null;
  try{ sessionStorage.removeItem(ADMIN_SESSION_KEY); }catch(e){}
  document.body.classList.remove('admin-on');
  adminBar.classList.remove('on');
  renderAllPanels();
}
document.getElementById('exitAdminBtn').addEventListener('click', leaveAdmin);

document.getElementById('resetMenuBtn').addEventListener('click', async ()=>{
  if (!confirm('Reset the entire menu and slideshow back to the original Biscotti defaults on ALL devices? This cannot be undone.')) return;
  try{
    const res = await adminFetch('/reset', {method:'POST'});
    applyMenu(res.menu);
    toast('Menu reset to the original defaults.');
  }catch(err){ saveFailed(err); }
});

/* ---- change staff username / password, from inside staff mode ---- */
const changePasswordModal = document.getElementById('changePasswordModal');
const changePasswordForm = document.getElementById('changePasswordForm');
const changePasswordError = document.getElementById('changePasswordError');

let cpEmail2Loaded = false;   // only send the secondary e-mail if we know what it was (so a failed load can't blank it)
function openChangePasswordModal(){
  changePasswordError.classList.remove('show');
  changePasswordForm.reset();
  cpEmail2Loaded = false;
  apiFetch('/staff/me', {headers: authHeaders()})
    .then(me=>{
      document.getElementById('cpNewEmail').value = me.email || '';
      document.getElementById('cpNewEmail2').value = me.email2 || '';
      cpEmail2Loaded = true;
    })
    .catch(()=>{ /* fine, leave blank */ });
  openModal(changePasswordModal);
}
document.getElementById('changePasswordBtn').addEventListener('click', openChangePasswordModal);
document.getElementById('changePasswordCancel').addEventListener('click', ()=>closeModal(changePasswordModal));
changePasswordModal.addEventListener('click', e=>{ if (e.target === changePasswordModal) closeModal(changePasswordModal); });

changePasswordForm.addEventListener('submit', async e=>{
  e.preventDefault();
  changePasswordError.classList.remove('show');
  const currentPassword = document.getElementById('cpCurrent').value;
  const newUsername = document.getElementById('cpNewUsername').value.trim();
  const newEmail = document.getElementById('cpNewEmail').value.trim();
  const newEmail2 = document.getElementById('cpNewEmail2').value.trim();
  const newPassword = document.getElementById('cpNewPassword').value;
  const confirmPassword = document.getElementById('cpConfirmPassword').value;

  if (newPassword !== confirmPassword){
    changePasswordError.textContent = 'New password and confirmation do not match.';
    changePasswordError.classList.add('show');
    return;
  }
  const btn = changePasswordForm.querySelector('button[type="submit"]');
  await withBusy(btn, 'Saving…', async ()=>{
    try{
      const res = await adminFetch('/staff/change-password', {
        method:'POST', body: JSON.stringify({ currentPassword, newUsername, newEmail, newPassword, ...(cpEmail2Loaded || newEmail2 ? { newEmail2 } : {}) })
      });
      ADMIN_TOKEN = res.token; // the old token was just retired — keep this device logged in
      try{ sessionStorage.setItem(ADMIN_SESSION_KEY, res.token); }catch(e){}
      closeModal(changePasswordModal);
      toast('Staff login updated. Other devices will need to log in again.');
    }catch(err){
      changePasswordError.textContent = err.message || 'Could not update. Please try again.';
      changePasswordError.classList.add('show');
    }
  });
});

/* ============================================================
   PRODUCT ADD / EDIT / DELETE
   ============================================================ */
const productModal = document.getElementById('productModal');
const productForm = document.getElementById('productForm');
let editingProduct = { cat:null, idx:null, id:null };

/* The order form prices cakes from four kinds of tag. Edit Cake shows them as number boxes and
   writes them back as ordinary tags, so the card, the calculator and the database always agree. */
const PRICED_KINDS = [
  { kind:'eggFree',  re:/^egg[\s-]?(free|less)/i, label:'Eggfree extra charge', input:'pfEggFree' },
  { kind:'twoLayer', re:/^2\s*layer/i, label:'2 Layer Charge/Kg', input:'pfTwoLayer' },
  { kind:'tier',     re:/^tier/i,       label:'Tier Charge/Kg',    input:'pfTier' },
  { kind:'small',    re:/^small/i,      label:'Small cake',        input:'pfSmall' },
  { kind:'mini',     re:/^mini/i,       label:'Mini cake',         input:'pfMini' }
];
function splitTags(tags){
  const used = {}, others = [];
  (tags || []).forEach(tag => {
    const text = String(tag).trim();
    const m = text.match(/₹\s*([\d,]+)/);
    // "Eggfree extra charge included" counts as a price too: ₹0
    const k = PRICED_KINDS.find(x => x.re.test(text) && !(x.kind in used) && (m || (x.kind === 'eggFree' && /includ/i.test(text))));
    if (k) used[k.kind] = { tag:text, value: m ? Number(m[1].replace(/,/g, '')) : 0 };
    else if (text) others.push(text);
  });
  return { used, others };
}
/* Rebuilds a cake's tag list from the price boxes (values: {eggFree, twoLayer, tier, small, mini} as typed).
   An empty box removes that tag; an unchanged value keeps the original wording. */
function composeTags(used, others, values){
  const out = [...others];
  PRICED_KINDS.forEach(k => {
    const raw = values[k.kind];
    if (raw === undefined || raw === null || String(raw).trim() === '' || isNaN(Number(raw))) return;
    const num = Number(raw), old = used[k.kind];
    const canon = k.kind === 'eggFree' ? (num === 0 ? 'Eggfree extra charge included' : `Eggfree extra charge ₹${num}`) : `${k.label} ₹${num}`;
    if (!old) out.push(canon);
    else if (old.value === num) out.push(old.tag);
    else out.push(k.kind === 'eggFree' ? canon : old.tag.replace(/₹\s*[\d,]+/, '₹' + num));
  });
  return out;
}
function buildTags(used, othersText){   // from the Edit cake popup
  const others = othersText ? othersText.split(',').map(t => t.trim()).filter(Boolean) : [];
  const values = {};
  PRICED_KINDS.forEach(k => { values[k.kind] = document.getElementById(k.input).value; });
  return composeTags(used, others, values);
}

function openProductModal(catId, idx){
  const isNew = idx === null;
  const item = isNew ? null : STATE.products[catId][idx];
  if (!isNew && !item.id){
    toast('The menu is still loading from the server. Please try again in a moment.', 'warn');
    refreshMenu(true);
    return;
  }
  const split = splitTags(isNew ? [] : item.t);
  editingProduct = { cat:catId, idx:idx, id: isNew ? null : item.id, used: split.used };
  document.getElementById('productModalTitle').textContent = isNew ? 'Add a New Cake' : 'Edit Cake';
  document.getElementById('pfImage').value = '';
  document.getElementById('pfName').value = isNew ? '' : item.n;
  document.getElementById('pfPrice').value = isNew ? '' : item.p;
  document.getElementById('pfTags').value = split.others.join(', ');
  PRICED_KINDS.forEach(k => { document.getElementById(k.input).value = split.used[k.kind] ? split.used[k.kind].value : ''; });
  const sel = document.getElementById('pfGroup');
  sel.innerHTML = '<option value="">No note</option>' + STATE.orderForm.groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
  sel.value = isNew ? '' : (item.group || '');
  openModal(productModal);
}
document.getElementById('productCancel').addEventListener('click', ()=>closeModal(productModal));
productModal.addEventListener('click', e=>{ if (e.target === productModal) closeModal(productModal); });

productForm.addEventListener('submit', async e=>{
  e.preventDefault();
  const name = document.getElementById('pfName').value.trim();
  const price = parseFloat(document.getElementById('pfPrice').value);
  const tags = buildTags(editingProduct.used, document.getElementById('pfTags').value.trim());
  if (!name || isNaN(price)) return;

  const { cat, id } = editingProduct;
  const file = document.getElementById('pfImage').files[0];
  const btn = productForm.querySelector('button[type="submit"]');

  await withBusy(btn, 'Saving…', async ()=>{
    try{
      const payload = { n:name, p:price, t:tags, group: document.getElementById('pfGroup').value };
      if (file) payload.img = await fileToDataUrl(file);   // omitted → the server keeps the current photo
      const res = id
        ? await adminFetch(`/products/${id}`, {method:'PUT', body: JSON.stringify(payload)})
        : await adminFetch(`/products/${cat}`, {method:'POST', body: JSON.stringify(payload)});
      applyMenu(res.menu);   // show exactly what the database now holds
      closeModal(productModal);
      toast('Saved — visible on every device.');
    }catch(err){ saveFailed(err); }
  });
});

document.getElementById('productPreview').addEventListener('click', () => {
  const name = document.getElementById('pfName').value.trim() || 'Your cake';
  const price = parseFloat(document.getElementById('pfPrice').value);
  if (isNaN(price)){ toast('Enter a price first, then test the calculator.', 'warn'); return; }
  const tags = buildTags(editingProduct.used, document.getElementById('pfTags').value.trim());
  const current = editingProduct.idx === null ? null : STATE.products[editingProduct.cat][editingProduct.idx];
  openCustomise(editingProduct.cat, null, { n:name, p:price, t:tags, img: current && current.img, group: document.getElementById('pfGroup').value, available:true });
});

async function deleteProduct(catId, idx){
  const item = STATE.products[catId][idx];
  if (!item.id){ toast('The menu is still loading from the server. Please try again in a moment.', 'warn'); refreshMenu(true); return; }
  if (!confirm(`Remove "${item.n}" from the menu?`)) return;
  try{
    const res = await adminFetch(`/products/${item.id}`, {method:'DELETE'});
    applyMenu(res.menu);
    toast('Removed.');
  }catch(err){ saveFailed(err); }
}

/* ============================================================
   SLIDE (collection text + photo) EDIT
   ============================================================ */
const slideModal = document.getElementById('slideModal');
const slideForm = document.getElementById('slideForm');
let editingSlideCat = null;

function openSlideModal(catId){
  editingSlideCat = catId;
  const cat = STATE.categories.find(c=>c.id===catId);
  document.getElementById('sfTagline').value = cat.tagline;
  document.getElementById('sfDesc').value = cat.desc;
  document.getElementById('sfImage').value = '';
  openModal(slideModal);
}
document.getElementById('slideCancel').addEventListener('click', ()=>closeModal(slideModal));
slideModal.addEventListener('click', e=>{ if (e.target === slideModal) closeModal(slideModal); });

function fileToDataUrl(file){
  // Compress/resize in the browser before this ever leaves the device.
  // Vercel's serverless functions hard-cap request AND response bodies at
  // 4.5MB — a raw phone photo (often 3-10MB) blows past that instantly, so
  // the save silently fails there even though it looked fine locally until
  // the next refresh pulled the old, unedited data back from the server.
  const MAX_DIMENSION = 900;
  const JPEG_QUALITY = 0.72;
  return new Promise((resolve, reject)=>{
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > MAX_DIMENSION || height > MAX_DIMENSION){
        if (width > height){ height = Math.round(height * MAX_DIMENSION / width); width = MAX_DIMENSION; }
        else { width = Math.round(width * MAX_DIMENSION / height); height = MAX_DIMENSION; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
    };
    img.onerror = (err) => { URL.revokeObjectURL(objectUrl); reject(err); };
    img.src = objectUrl;
  });
}

slideForm.addEventListener('submit', async e=>{
  e.preventDefault();
  const catId = editingSlideCat;
  const tagline = document.getElementById('sfTagline').value.trim();
  const desc = document.getElementById('sfDesc').value.trim();
  const file = document.getElementById('sfImage').files[0];
  const btn = slideForm.querySelector('button[type="submit"]');

  await withBusy(btn, 'Saving…', async ()=>{
    try{
      const body = { tagline, desc };
      if (file) body.image = await fileToDataUrl(file);
      const res = await adminFetch(`/categories/${catId}`, {method:'PUT', body: JSON.stringify(body)});
      current = Math.max(0, res.menu.categories.findIndex(c=>c.id===catId)); // show the slide that was just edited
      applyMenu(res.menu);
      closeModal(slideModal);
      toast('Saved — visible on every device.');
    }catch(err){ saveFailed(err); }
  });
});

/* ============================================================
   CATEGORY (menu tab) PHOTO EDIT
   ============================================================ */
const catImageModal = document.getElementById('catImageModal');
const catImageForm = document.getElementById('catImageForm');
let editingCatImageId = null;

function openCatImageModal(catId){
  editingCatImageId = catId;
  document.getElementById('cfImage').value = '';
  openModal(catImageModal);
}
document.getElementById('catImageCancel').addEventListener('click', ()=>closeModal(catImageModal));
catImageModal.addEventListener('click', e=>{ if (e.target === catImageModal) closeModal(catImageModal); });

catImageForm.addEventListener('submit', async e=>{
  e.preventDefault();
  const file = document.getElementById('cfImage').files[0];
  if (!file) return;
  const btn = catImageForm.querySelector('button[type="submit"]');
  await withBusy(btn, 'Uploading…', async ()=>{
    try{
      const dataUrl = await fileToDataUrl(file);
      const res = await adminFetch(`/categories/${editingCatImageId}`, {method:'PUT', body: JSON.stringify({image: dataUrl})});
      applyMenu(res.menu);
      closeModal(catImageModal);
      toast('Photo saved — visible on every device.');
    }catch(err){ saveFailed(err); }
  });
});

/* ============================================================
   BAKE ROOM GALLERY
   ============================================================ */
/* ---- real custom cakes we've baked, with lightbox ---- */
const galleryGrid = document.getElementById('galleryGrid');

function renderGallery(){
  if (!galleryGrid) return;
  const imgs = STATE.gallery || GALLERY_IMAGES;
  galleryGrid.innerHTML = imgs.map((src, i)=>`
    <div class="gallery-item-wrap">
      <button class="gallery-item" data-idx="${i}" aria-label="View cake photo ${i+1} full size">
        <img src="${esc(src)}" alt="Custom cake by Biscotti" loading="lazy">
      </button>
      <button class="icon-btn gallery-whatsapp" data-action="enquire-gallery" data-idx="${i}" title="Ask about this cake on WhatsApp">${whatsappIconSvg()}</button>
      <button class="icon-btn gallery-delete edit-affordance" data-action="delete-gallery" data-idx="${i}" title="Remove photo">${trashIconSvg()}</button>
    </div>
  `).join('');
}
renderGallery();

const lightbox = document.getElementById('lightbox');
const lightboxImg = document.getElementById('lightboxImg');
let lightboxIdx = 0;

function openLightbox(i){
  lightboxIdx = i;
  lightboxImg.src = (STATE.gallery || GALLERY_IMAGES)[i];
  lightbox.classList.add('open');
}
function closeLightbox(){ lightbox.classList.remove('open'); }
function lightboxStep(dir){
  const imgs = STATE.gallery || GALLERY_IMAGES;
  lightboxIdx = (lightboxIdx + dir + imgs.length) % imgs.length;
  lightboxImg.src = imgs[lightboxIdx];
}

if (galleryGrid){
  galleryGrid.addEventListener('click', async e=>{
    const delBtn = e.target.closest('[data-action="delete-gallery"]');
    if (delBtn){
      const idx = parseInt(delBtn.dataset.idx);
      const photoId = STATE.galleryIds && STATE.galleryIds[idx];
      if (!photoId){ toast('The gallery is still loading from the server. Please try again in a moment.', 'warn'); refreshMenu(true); return; }
      if (!confirm('Remove this photo from the Bake Room gallery?')) return;
      try{
        const res = await adminFetch(`/gallery/${photoId}`, {method:'DELETE'});
        applyMenu(res.menu);
        toast('Photo removed.');
      }catch(err){ saveFailed(err); }
      return;
    }
    const waBtn = e.target.closest('[data-action="enquire-gallery"]');
    if (waBtn){
      enquireGalleryPhoto(parseInt(waBtn.dataset.idx));
      return;
    }
    const btn = e.target.closest('.gallery-item');
    if (!btn) return;
    openLightbox(parseInt(btn.dataset.idx));
  });
}

function enquireGalleryPhoto(idx){
  const imgs = STATE.gallery || GALLERY_IMAGES;
  sendWhatsappEnquiry(`Hi Biscotti! I saw this cake in your Bake Room gallery (photo ${idx + 1}) and I'd like to enquire about getting something similar made.`, imgs[idx]);
}

document.getElementById('lightboxClose').addEventListener('click', closeLightbox);
document.getElementById('lightboxPrev').addEventListener('click', ()=>lightboxStep(-1));
document.getElementById('lightboxNext').addEventListener('click', ()=>lightboxStep(1));
lightbox.addEventListener('click', e=>{ if (e.target === lightbox) closeLightbox(); });
document.addEventListener('keydown', e=>{
  if (!lightbox.classList.contains('open')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowRight') lightboxStep(1);
  if (e.key === 'ArrowLeft') lightboxStep(-1);
});

/* ---- add a new Bake Room photo (staff mode) ---- */
const addGalleryBtn = document.getElementById('addGalleryBtn');
const addGalleryInput = document.getElementById('addGalleryInput');
if (addGalleryBtn && addGalleryInput){
  addGalleryBtn.addEventListener('click', ()=> addGalleryInput.click());
  addGalleryInput.addEventListener('change', async ()=>{
    const file = addGalleryInput.files[0];
    if (!file) return;
    try{
      toast('Uploading photo…', null, 2500);
      const dataUrl = await fileToDataUrl(file);
      const res = await adminFetch('/gallery', {method:'POST', body: JSON.stringify({image: dataUrl})});
      applyMenu(res.menu);
      toast('Photo added — visible on every device.');
    }catch(err){ saveFailed(err); }
    addGalleryInput.value = '';
  });
}

/* ---- staff: save the price boxes on a menu card ---- */
const PE_KEYS = ['eggFree', 'twoLayer', 'tier', 'small', 'mini'];
async function savePriceEdit(wrap){
  const item = STATE.products[wrap.dataset.cat][parseInt(wrap.dataset.idx)];
  if (!item || !item.id){ toast('The menu is still loading from the server. Please try again in a moment.', 'warn'); return; }
  const vals = {};
  wrap.querySelectorAll('[data-pe]').forEach(i => { vals[i.dataset.pe] = i.value.trim(); });
  const p = parseFloat(vals.p);
  if (isNaN(p) || p < 0){ toast('Enter a valid price per kg.', 'warn'); wrap.querySelector('[data-pe="p"]').value = item.p; return; }
  if (PE_KEYS.some(k => vals[k] !== '' && (isNaN(Number(vals[k])) || Number(vals[k]) < 0))){ toast('Prices must be numbers (0 or more).', 'warn'); return; }
  const split = splitTags(item.t);
  const tags = composeTags(split.used, split.others, vals);
  try{
    const res = await adminFetch(`/products/${item.id}`, {method:'PUT', body: JSON.stringify({ n:item.n, p, t:tags, group:item.group })});
    applyMenuQuiet(res.menu);     // no full redraw: the staff member may be tabbing to the next box
    const fresh = STATE.products[wrap.dataset.cat][parseInt(wrap.dataset.idx)];
    const card = wrap.closest('.product-card');
    card.querySelector('.product-tags').outerHTML = productTagsHtml(fresh);
    card.querySelector('.product-price').textContent = currency(fresh.p);
    const used = splitTags(fresh.t).used;
    PE_KEYS.forEach(k => { const el = wrap.querySelector(`[data-pe="${k}"]`); if (el && document.activeElement !== el) el.value = used[k] ? used[k].value : ''; });
    toast('Price saved');
  }catch(err){ saveFailed(err); }
}

/* ---- staff: order-notice groups as rows (name | note | remove), used by two popups ---- */
function groupRowHtml(g){
  const gid = g.id || ('new-' + Math.random().toString(36).slice(2, 8));
  return `<div class="grp-row" data-gid="${esc(gid)}">
    <input data-group="${esc(gid)}" data-f="name" maxlength="80" value="${esc(g.name || '')}" placeholder="Group name, e.g. Same-Day Cakes (4–6 Hours)" aria-label="Group name">
    <input data-group="${esc(gid)}" data-f="note" maxlength="240" value="${esc(g.note || '')}" placeholder="Please place your order … in advance." aria-label="Note message">
    <button type="button" class="btn small danger" data-f="remove-group" title="Remove this group">Remove</button>
  </div>`;
}
function renderGroupRows(container, groups){
  container.innerHTML = '<div class="grp-head"><span>Group name</span><span>Note message (shown after “Note:”)</span><span></span></div>' + groups.map(groupRowHtml).join('');
}
function addGroupRow(container){
  container.insertAdjacentHTML('beforeend', groupRowHtml({}));
  container.lastElementChild.querySelector('input').focus();
}
function collectGroups(container){
  return [...container.querySelectorAll('.grp-row')].map(row => ({
    id: row.dataset.gid.startsWith('new-') ? undefined : row.dataset.gid,
    name: row.querySelector('[data-f="name"]').value.trim(),
    note: row.querySelector('[data-f="note"]').value.trim()
  }));
}
function wireGroupRows(container, addBtn){
  container.addEventListener('click', e => { const rm = e.target.closest('[data-f="remove-group"]'); if (rm) rm.closest('.grp-row').remove(); });
  addBtn.addEventListener('click', () => addGroupRow(container));
}

const noticesModal = document.getElementById('noticesModal');
function openNoticesModal(){
  renderGroupRows(document.getElementById('ntGroups'), STATE.orderForm.groups);
  document.getElementById('ntError').classList.remove('show');
  openModal(noticesModal);
}
bindPanels('click', e => { if (e.target.closest('[data-action="edit-notices"]')) openNoticesModal(); });
wireGroupRows(document.getElementById('ntGroups'), document.getElementById('ntAddGroup'));
document.getElementById('ntCancel').addEventListener('click', () => closeModal(noticesModal));
document.getElementById('ntSave').addEventListener('click', async () => {
  const btn = document.getElementById('ntSave');
  await withBusy(btn, 'Saving…', async () => {
    try{
      // only the groups are sent: every other order-form setting stays exactly as it is
      const res = await adminFetch('/order-form', { method:'PATCH', body: JSON.stringify({ form: { groups: collectGroups(document.getElementById('ntGroups')) } }) });
      applyMenu(res.menu);
      closeModal(noticesModal);
      toast('Order notices saved — visible on every device.');
    }catch(err){
      const box = document.getElementById('ntError');
      box.textContent = (err && err.message) || 'Could not save. Please try again.';
      box.classList.add('show');
    }
  });
});

/* ============================================================
   CUSTOMISE YOUR CAKE  →  ADD-ONS  →  WHATSAPP   (menu cakes)
   Tapping the WhatsApp icon on a menu cake opens the "Customise
   Your Cake" form. "Next" opens the add-ons step, and "Continue to
   WhatsApp" sends everything the customer chose (plus the cake
   photo link) as one enquiry message.

   Prices come from the cake's own data, so staff change them with
   the normal "Edit cake" screen:
     price per kg      = the cake's price
     2 Layer / Tier    = tags "2 Layer Charge/Kg ₹N" / "Tier Charge/Kg ₹N"
     Small / Mini cake = tags "Small cake ₹N" / "Mini cake ₹N"
   Wording, Heart-Shaped / Egg-Free charges, delivery rules and the
   add-ons (photo, text, price) are edited from the staff bar:
   "Order form & add-ons".
   ============================================================ */
const CZ_WEIGHTS = [
  {id:'1',    label:'1 kg',   kg:1},
  {id:'1.5',  label:'1.5 kg', kg:1.5, needsTwoLayer:true},
  {id:'2',    label:'2 kg',   kg:2},
  {id:'3',    label:'3 kg',   kg:3},
  {id:'small', label:'Small Cake'},
  {id:'mini',  label:'Mini Cake'}
];
const CZ_TIMES = (()=>{
  const out = [];
  for (let m = 9*60; m <= 21*60; m += 30){
    const h = Math.floor(m/60), mm = m % 60;
    out.push(`${((h+11)%12)+1}:${String(mm).padStart(2,'0')} ${h < 12 ? 'AM' : 'PM'}`);
  }
  return out;
})();
const CZ_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const CZ_DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

let cz = null; // the order being built: { item, cat, cfg, addons, styles[], weight, delivery, allergy, addonIds[], form{} }
const czEl = id => document.getElementById(id);
const customiseModal = czEl('customiseModal');
const addonsModal = czEl('addonsModal');

/* ---------- helpers: staff-configured sizes, note banner ---------- */
const CZ_CUSTOM_STYLES = ['two_layer', 'tier', 'heart'];   // these make the cake a "Custom & Tiered" order
const CZ_CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
function czWeightList(cfg){
  const rank = w => w.id === 'mini' ? 0 : w.id === 'small' ? 1 : 2 + (w.kg || 0);
  const known = new Map(CZ_WEIGHTS.map(w => [w.id, w]));
  return (cfg.weights && cfg.weights.length ? cfg.weights : CZ_WEIGHTS).map(c => {
    const b = known.get(c.id) || {};
    const w = { ...b, id: c.id, label: c.label || b.label, enabled: c.enabled !== false, styles: Array.isArray(c.styles) ? c.styles : b.styles };
    const kg = c.kg != null ? Number(c.kg) : b.kg;
    if (kg != null) w.kg = kg;
    return w;
  }).filter(w => w.enabled).sort((x, y) => rank(x) - rank(y));
}
/* Which "Customize Your Cake" styles the chosen weight allows (null = all of them). */
function czWeightStyles(){
  const w = cz && cz.weights.find(x => x.id === cz.weight);
  if (w && w.kg === 1.5) return ['two_layer'];   // 1.5 kg is always a Two Layer Cake: every other style is disabled
  return w && Array.isArray(w.styles) ? w.styles : null;
}
function czStyleRuleText(){
  const w = cz.weights.find(x => x.id === cz.weight);
  if (!w || !Array.isArray(w.styles)) return '';
  const names = cz.cfg.styles.filter(s => w.styles.includes(s.id) && s.enabled !== false).map(s => s.label);
  if (!names.length) return `${w.label} cannot be customised.`;
  return `For ${w.label}, only ${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} available.`;
}
function leadNoteFor(groups, id){
  const g = (groups || []).find(x => x.id === id);
  return g && g.note ? g.note : '';
}
function setLeadBanner(el, note){
  el.innerHTML = note ? `${CZ_CLOCK}<div><b>Note:</b> ${esc(note)}</div>` : '';
  el.hidden = !note;
}

/* ---------- preparation timing: follows the cake's group note (as staff edited it) ---------- */
function parseLeadHours(text){
  const m = /(\d+(?:\.\d+)?)\s*(?:(?:[–—-]|to)\s*\d+(?:\.\d+)?\s*)?(hours?|hrs?|days?)/i.exec(String(text || ''));
  if (!m) return 0;
  return Number(m[1]) * (/^d/i.test(m[2]) ? 24 : 1);   // a range like 4–6 hours starts at its first number
}
function czLeadNote(){
  const custom = cz.styles.some(id => CZ_CUSTOM_STYLES.includes(id));
  return (custom && leadNoteFor(cz.cfg.groups, 'custom')) || leadNoteFor(cz.cfg.groups, cz.item.group);
}
const CZ_MIN_LEAD_HOURS = 1.5;   // nothing can be booked sooner than 1½ hours from now
const czLeadHours = () => Math.max(parseLeadHours(czLeadNote()), CZ_MIN_LEAD_HOURS);
function czSlotDT(day, label){
  const m = /^(\d+):(\d+) (AM|PM)$/.exec(label);
  let h = Number(m[1]) % 12 + (m[3] === 'PM' ? 12 : 0);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, Number(m[2]));
}
const czISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function czEarliest(){ return new Date(Date.now() + czLeadHours() * 3600000); }
function czRebuildTimes(strict){
  const dateEl = czEl('czDate'), sel = czEl('czTime');
  const earliest = czEarliest();
  let first = new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate());
  while (!CZ_TIMES.some(t => czSlotDT(first, t) >= earliest)) first.setDate(first.getDate() + 1);
  const minISO = czISO(first);
  if (dateEl.min !== minISO) dateEl.min = minISO;   // re-setting the same min makes Chrome drop a half-typed date
  const errEl = czEl('czErr-date');
  // While someone is still typing a date (year 0002, 0020 ...) the value is not a real date yet: never wipe it then.
  const complete = /^\d{4}-\d{2}-\d{2}$/.test(dateEl.value) && dateEl.value >= '2000-01-01';
  const tooSoon = complete && dateEl.value < dateEl.min;
  if (tooSoon && strict){   // the person has finished choosing: say so instead of silently clearing
    errEl.textContent = `That date is too soon for this cake. The earliest is ${czDateLabel(dateEl.min)}.`; errEl.classList.add('show');
    dateEl.value = ''; czDateMark();
  }
  const day = complete && !tooSoon ? new Date(dateEl.value + 'T00:00') : null;
  const times = day ? CZ_TIMES.filter(t => czSlotDT(day, t) >= earliest) : [];
  // Only touch the list when its contents really change: rebuilding an open phone picker closes it and loses the choice.
  const sig = `${day ? 1 : 0}|${times.join(',')}`;
  if (cz._timeSig !== sig){
    const keep = sel.value;
    sel.disabled = !day || !times.length;
    sel.innerHTML = `<option value="">${!day ? 'Select date first' : (times.length ? 'Select time' : 'No time left on this day')}</option>` + times.map(t => `<option value="${t}">${t}</option>`).join('');
    if (times.includes(keep)) sel.value = keep;
    cz._timeSig = sig;
  }
  let n = czEl('czTimeNote');
  if (!n){ n = document.createElement('div'); n.id = 'czTimeNote'; n.className = 'cz-note'; sel.closest('.cz-sec').querySelector('div').appendChild(n); }
  const h = czLeadHours();
  const firstSlot = CZ_TIMES.find(t => czSlotDT(first, t) >= earliest);
  n.textContent = h ? `Earliest available: ${czDateLabel(czISO(first))}, ${firstSlot} (this cake needs at least ${h} hour${h === 1 ? '' : 's'}).` : '';
  n.hidden = !h;
  czChipsRender(first);
}
/* Tap-to-choose date and time: works on every phone, no calendar pop-up needed. The hidden date and time fields below stay the single source of truth. */
const CZ_DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], CZ_MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const CZ_MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
function czChipsRender(first){   // draws the month calendar and the time buttons from the hidden date / time fields
  const dEl = czEl('czDate'), sel = czEl('czTime'), cur = dEl.value, minISO = czISO(first), todayISO = czISO(new Date());
  const pad = n => String(n).padStart(2, '0'), ym = (y, m) => `${y}-${pad(m)}`;
  let [y, m] = (cz._calMonth || (/^\d{4}-\d{2}-\d{2}$/.test(cur) && cur >= minISO ? cur : minISO).slice(0, 7)).split('-').map(Number);
  const minYM = minISO.slice(0, 7);
  if (ym(y, m) < minYM) [y, m] = minYM.split('-').map(Number);
  cz._calMonth = ym(y, m);
  const [my, mm] = minYM.split('-').map(Number), monthsFromMin = (y - my) * 12 + (m - mm);
  const lead = new Date(y, m - 1, 1).getDay(), dim = new Date(y, m, 0).getDate();
  let cells = '<span></span>'.repeat(lead);
  for (let d = 1; d <= dim; d++){
    const k = `${y}-${pad(m)}-${pad(d)}`, off = k < minISO, on = k === cur;
    cells += `<button type="button" class="cz-day${on ? ' on' : ''}${k === todayISO ? ' today' : ''}" data-date="${k}"${off ? ' disabled' : ''} aria-pressed="${on}" aria-label="${d} ${CZ_MONTH_NAMES[m - 1]} ${y}">${d}</button>`;
  }
  czEl('czCal').innerHTML = `<div class="cz-cal-head"><button type="button" class="cz-calnav" data-calnav="-1" aria-label="Previous month"${monthsFromMin <= 0 ? ' disabled' : ''}>&lsaquo;</button><b>${CZ_MONTH_NAMES[m - 1]} ${y}</b><button type="button" class="cz-calnav" data-calnav="1" aria-label="Next month"${monthsFromMin >= 12 ? ' disabled' : ''}>&rsaquo;</button></div>`
    + `<div class="cz-cal-grid">${CZ_DOW.map(w => `<i>${w.slice(0, 2)}</i>`).join('')}${cells}</div>`;
  const times = [...sel.options].map(o => o.value).filter(Boolean), tbox = czEl('czTimeChips');
  czEl('czDateTxt').textContent = /^\d{4}-\d{2}-\d{2}$/.test(cur) ? czDateLabel(cur) : 'Select date';
  czEl('czDateBtn').classList.toggle('has-value', !!cur);
  czEl('czTimeTxt').textContent = !cur ? 'Select date first' : (sel.value || (times.length ? 'Select time' : 'No time left'));
  czEl('czTimeBtn').disabled = !cur || !times.length; czEl('czTimeBtn').classList.toggle('has-value', !!sel.value);
  czClockRender(times, sel.value);
  tbox.innerHTML = !cur ? '<p class="cz-note" style="grid-column:1/-1">Choose a date first to see the times.</p>'
    : (times.length ? times.map(t => `<button type="button" class="cz-chip${t === sel.value ? ' on' : ''}" data-time="${t}" aria-pressed="${t === sel.value}"><b>${t}</b></button>`).join('')
      : '<p class="cz-note" style="grid-column:1/-1">No time left on this day. Please choose another date.</p>');
}
/* ---- time as a clock face: hour, then minutes, with AM / PM ---- */
const czTimeStr = (h, m, ap) => `${h}:${String(m).padStart(2, '0')} ${ap}`;
function czTimeParse(t){ const x = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(t || ''); return x ? { h: Number(x[1]), m: Number(x[2]), ap: x[3] } : null; }
function czClockRender(times, selected){
  const box = czEl('czClock'); if (!box) return;
  const V = new Set(times), sv = czTimeParse(selected), k = cz._clk || (cz._clk = { view: 'h', h: null, m: null, ap: null });
  if (sv && !k.seeded){ Object.assign(k, { h: sv.h, m: sv.m, ap: sv.ap }); }   // start from the time already chosen, once
  if (sv || times.length) k.seeded = true;
  const hasAp = ap => times.some(t => (czTimeParse(t) || {}).ap === ap);
  if (times.length && (!k.ap || !hasAp(k.ap))) k.ap = (times.map(czTimeParse).filter(Boolean)[0] || { ap: 'AM' }).ap;   // start on the first period that has a free time
  if (!k.ap) k.ap = 'AM';
  const hOk = h => [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].some(m => V.has(czTimeStr(h, m, k.ap)));
  const mOk = m => k.h != null && V.has(czTimeStr(k.h, m, k.ap));
  const R = 88, C = 116, items = [];
  const place = (n, label, on, ok, attr) => {
    const ang = (n / 12) * 2 * Math.PI - Math.PI / 2, x = C + R * Math.cos(ang), y = C + R * Math.sin(ang);
    return `<button type="button" class="cz-cnum${on ? ' on' : ''}" style="left:${x}px;top:${y}px" ${attr}${ok ? '' : ' disabled'}>${label}</button>`;
  };
  let dial = '', handN = null;
  if (k.view === 'h'){
    for (let h = 1; h <= 12; h++){ dial += place(h % 12, h, k.h === h, hOk(h), `data-ch="${h}"`); }
    if (k.h != null) handN = k.h % 12;
  } else {
    for (let i = 0; i < 12; i++){ const m = i * 5; dial += place(i, String(m).padStart(2, '0'), k.m === m && k.h != null, mOk(m), `data-cm="${m}"`); }
    if (k.m != null) handN = k.m / 5;
  }
  const hand = handN == null ? '' : `<span class="cz-hand" style="transform:rotate(${handN * 30}deg)"></span>`;
  const hh = k.h == null ? '--' : k.h, mm = k.view === 'm' || k.m != null ? (k.m == null ? '--' : String(k.m).padStart(2, '0')) : '--';
  box.innerHTML = `<div class="cz-chead"><button type="button" class="cz-cbig${k.view === 'h' ? ' on' : ''}" data-cview="h">${hh}</button><b>:</b><button type="button" class="cz-cbig${k.view === 'm' ? ' on' : ''}" data-cview="m"${k.h == null ? ' disabled' : ''}>${mm}</button>`
    + `<div class="cz-cap"><button type="button" class="${k.ap === 'AM' ? 'on' : ''}" data-cap="AM"${hasAp('AM') ? '' : ' disabled'}>AM</button><button type="button" class="${k.ap === 'PM' ? 'on' : ''}" data-cap="PM"${hasAp('PM') ? '' : ' disabled'}>PM</button></div></div>`
    + `<p class="cz-chint">${k.view === 'h' ? 'Choose the hour' : 'Now choose the minutes'}</p>`
    + `<div class="cz-dial">${hand}<i class="cz-dot"></i>${dial}</div>`;
  const list = czEl('czTimeChips'); list.hidden = !k.list; box.hidden = !!k.list;
  czEl('czListBtn').textContent = k.list ? 'Show the clock' : 'Show times as a list';
}
function czClockPick(t){ czEl('czTime').value = t; czEl('czErr-date').classList.remove('show'); const k = cz._clk; Object.assign(k, czTimeParse(t), { view: 'h' }); czRebuildTimes(); czPop('czPopTime', false); }
function czPop(id, open){   // the date calendar and the time list open under their fields; only one at a time
  ['czPopDate', 'czPopTime'].forEach(k => {
    const box = czEl(k), btn = czEl(k === 'czPopDate' ? 'czDateBtn' : 'czTimeBtn');
    const want = k === id ? (open === undefined ? box.hidden : open) : false;
    box.hidden = !want; btn.setAttribute('aria-expanded', String(want));
  });
}
const czClosePops = () => czPop('', false);
document.addEventListener('click', e => { if (cz && e.target.isConnected && !e.target.closest('.cz-pickwrap')) czClosePops(); });   // a tapped day is re-drawn and so no longer connected: that is not an outside click
document.addEventListener('keydown', e => { if (e.key === 'Escape') czClosePops(); });
czEl('czSecDate').addEventListener('click', e => {
  if (!cz) return;
  const ch = e.target.closest('[data-ch]'), cm = e.target.closest('[data-cm]'), cap = e.target.closest('[data-cap]'), cv = e.target.closest('[data-cview]'), cl = e.target.closest('[data-clist]');
  if (ch || cm || cap || cv || cl){
    const k = cz._clk || (cz._clk = { view: 'h', h: null, m: null, ap: null });
    if (ch){ k.h = Number(ch.dataset.ch); k.view = 'm'; const ms = [0, 30].concat([5, 10, 15, 20, 25, 35, 40, 45, 50, 55]); const ok = ms.find(m => [...czEl('czTime').options].some(o => o.value === czTimeStr(k.h, m, k.ap))); k.m = null; if (ok == null) k.view = 'h'; }
    else if (cm){ k.m = Number(cm.dataset.cm); return czClockPick(czTimeStr(k.h, k.m, k.ap)); }
    else if (cap){ k.ap = cap.dataset.cap; if (k.h != null && k.m != null && [...czEl('czTime').options].some(o => o.value === czTimeStr(k.h, k.m, k.ap))) return czClockPick(czTimeStr(k.h, k.m, k.ap)); k.h = null; k.m = null; k.view = 'h'; }
    else if (cv){ k.view = cv.dataset.cview; }
    else if (cl){ k.list = !k.list; }
    czRebuildTimes(); return;
  }
  const d = e.target.closest('[data-date]'), t = e.target.closest('[data-time]'), nav = e.target.closest('[data-calnav]'), pb = e.target.closest('#czDateBtn, #czTimeBtn');
  if (pb){ if (!pb.disabled) czPop(pb.id === 'czDateBtn' ? 'czPopDate' : 'czPopTime'); }
  else if (d && !d.disabled){
    czEl('czDate').value = d.dataset.date; czDateChanged(true);
    czPop('czPopDate', false);
    if (!czEl('czTimeBtn').disabled) czPop('czPopTime', true);   // next: pick the time
  }
  else if (t){ czEl('czTime').value = t.dataset.time; czEl('czErr-date').classList.remove('show'); czRebuildTimes(); czPop('czPopTime', false); }
  else if (nav && !nav.disabled){
    let [y, m] = cz._calMonth.split('-').map(Number); m += Number(nav.dataset.calnav); if (m < 1){ m = 12; y--; } if (m > 12){ m = 1; y++; }
    cz._calMonth = `${y}-${String(m).padStart(2, '0')}`; czRebuildTimes();
  }
});
setInterval(() => { try{ if (cz && !cz.short) czRebuildTimes(); }catch(_){} }, 30000);   // slots that pass while the form is open disappear
/* a staff edit to a group's note reaches an open order form within the 30-second menu refresh */
function czOnMenu(){
  if (!cz || cz.preview) return;
  cz.cfg.groups = JSON.parse(JSON.stringify(STATE.orderForm.groups));
  cz._timeSig = null;
  czRefresh();
}

/* ---------- pricing (pure functions) ---------- */
function parseCakePricing(item){
  const out = { eggFree:null, twoLayer:null, tier:null, small:null, mini:null };
  (item.t || []).forEach(tag => {
    const text = String(tag).trim().toLowerCase();
    const m = text.match(/₹\s*([\d,]+)/);
    if (/^egg[\s-]?(free|less)/.test(text) && out.eggFree == null){   // "Eggfree extra charge ₹50" or "… included" (= 0)
      out.eggFree = m ? Number(m[1].replace(/,/g, '')) : null;   // "included" = use the default Eggless charge
      return;
    }
    if (!m) return;
    const v = Number(m[1].replace(/,/g, ''));
    if (/^2\s*layer/.test(text) && out.twoLayer == null) out.twoLayer = v;
    else if (/^tier/.test(text) && out.tier == null) out.tier = v;
    else if (/^small/.test(text) && out.small == null) out.small = v;
    else if (/^mini/.test(text) && out.mini == null) out.mini = v;
  });
  return out;
}
function czStyleAvailable(id, pr){
  if (id === 'two_layer') return pr.twoLayer != null;
  if (id === 'tier') return pr.tier != null;
  return true;
}
// Egg-free is a flat charge: the cake's own price if it has one, otherwise the default set in "Order form & add-ons".
function czEggCharge(pr, cfg){
  if (pr.eggFree != null) return pr.eggFree;
  const st = (cfg.styles || []).find(x => x.id === 'egg_free');
  return (st && Number(st.perKg)) || 0;
}
function czStyleRate(id, pr, cfg){
  if (id === 'two_layer') return pr.twoLayer;
  if (id === 'tier') return pr.tier;
  const st = cfg.styles.find(s => s.id === id);
  return (st && Number(st.perKg)) || 0;
}
const CZ_CHARGE_NAMES = { two_layer:'2 Layer Cake Charge', tier:'Tier Cake Charge', heart:'Heart Shape Cake Charge', egg_free:'Eggless Cake Charge' };
/* ---------- several cakes in one order: earlier cakes wait in this browser (3 h) until the order is sent ---------- */
const CART_KEY = 'biscotti_cart_v1', CART_TTL = 3 * 3600 * 1000;
function cartLoad(){
  try{ const c = JSON.parse(localStorage.getItem(CART_KEY) || 'null'); if (c && Array.isArray(c.items) && Date.now() - c.t < CART_TTL) return c.items.filter(i => i && i.data); }catch(_){}
  return [];
}
function cartSave(items){
  try{ if (items.length) localStorage.setItem(CART_KEY, JSON.stringify({ t: Date.now(), items })); else localStorage.removeItem(CART_KEY); }catch(_){}
  cartRender();
}
function czPriorEntries(){   // earlier cakes of this order, with their place in the basket (the cake being edited is left out)
  if (!cz || cz.preview) return [];
  return (cz.cartSnapshot || cartLoad()).map((it, i) => ({ it, i })).filter(e => e.i !== cz.editIndex);
}
const cartPrior = () => cz ? czPriorEntries().map(e => e.it) : cartLoad();
const cartLabel = i => `${i.name}${i.qty > 1 ? ' × ' + i.qty : ''}`;
const cartSum = items => items.reduce((t, i) => t + (Number(i.total) || 0), 0);
function cartRender(){
  const bar = document.getElementById('cartBar'); if (!bar) return;
  const items = cartLoad();
  bar.hidden = !items.length;
  if (!items.length) return;
  document.getElementById('cartBarCount').textContent = `${items.length} cake${items.length > 1 ? 's' : ''} in your order`;
  document.getElementById('cartBarSub').textContent = `${items.map(cartLabel).join(', ')} · ${currency(cartSum(items))}`;
}
function czCartNoteRender(){ const el = czEl('czCartNote'); el.hidden = true; el.innerHTML = ''; }   // the earlier-cake preview card replaces this note
const czMulti = c => { const m = ((c && c.cfg) || STATE.orderForm).multi || {}; return { maxCakes: Math.max(1, Math.round(Number(m.maxCakes)) || 2), maxQty: Math.max(1, Math.round(Number(m.maxQty)) || 10), qtyEnabled: m.qtyEnabled !== false }; };
/* stock: staff set how many of each cake are left (empty = no limit); what is already in this customer's basket counts against it */
function liveProduct(item){
  if (!item || item.id == null) return item;
  for (const k of Object.keys(STATE.products)){ const f = STATE.products[k].find(p => p.id === item.id); if (f) return f; }
  return item;
}
const stockOf = item => { const p = liveProduct(item); return p && p.stock != null ? Number(p.stock) : null; };
const basketQtyOf = (item, entries) => item && item.id != null ? entries.reduce((t, e) => t + (e.it.data.item.id === item.id ? (Number(e.it.qty) || 1) : 0), 0) : 0;
function czStockLeft(c){
  const st = stockOf(c.item);
  if (st == null || c.preview) return Infinity;
  return Math.max(0, st - basketQtyOf(c.item, c === cz ? czPriorEntries() : []));
}
const czQtyAllowed = c => { const m = czMulti(c); return m.qtyEnabled && m.maxQty > 1; };   // one staff switch for every cake
const czQtyMaxFor = c => czQtyAllowed(c) ? Math.max(1, Math.min(czMulti(c).maxQty, czStockLeft(c))) : 1;
const czQtyOf = c => Math.min(czQtyMaxFor(c), Math.max(1, Math.round(Number(c.qty)) || 1));
function czPrice(c){
  const pr = parseCakePricing(c.item);
  const w = (c.weights || CZ_WEIGHTS).find(x => x.id === c.weight);
  const addonsTotal = (c.addonSel || []).reduce((t, s) => { const a = c.addons.find(x => String(x.id) === String(s.id)); return t + (a ? (Number(a.price) || 0) * s.qty : 0); }, 0);
  let base = null; const charges = [];
  if (w){
    c.styles.forEach(id => {
      let amount = 0;
      if (id === 'egg_free') amount = Number(czEggCharge(pr, c.cfg)) || 0;                        // flat
      else if (id === 'heart') amount = Number(czStyleRate(id, pr, c.cfg)) || 0;                  // flat
      else if (w.kg) amount = Math.round((Number(czStyleRate(id, pr, c.cfg)) || 0) * w.kg);       // per kg; not for Small / Mini
      if (amount > 0) charges.push({ id, label: CZ_CHARGE_NAMES[id] || id, amount });
    });
    base = w.kg ? Math.round(c.item.p * w.kg) : (w.id === 'small' ? pr.small : pr.mini);
  }
  const styleCharge = charges.reduce((t, x) => t + x.amount, 0);
  const delivery = 0; // the exact distance charge is confirmed on WhatsApp
  const qty = czQtyOf(c);
  const total = base == null ? null : (base + styleCharge) * qty + delivery + addonsTotal;   // add-ons are per cake order line, not multiplied
  return { base, styleCharge, charges, delivery, addonsTotal, total, pr, weight: w, qty };
}

/* ---------- helpers ---------- */
function czTodayISO(){
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function czDateLabel(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${CZ_DAYS[d.getDay()]}, ${d.getDate()} ${CZ_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
const czOneLine = t => waPlain(t).replace(/\s+/g, ' ').trim();
const czSelectedStyleLabels = (c = cz) => c.styles.map(id => {
  const st = c.cfg.styles.find(s => s.id === id);
  return czOneLine(st ? st.label : id);
});

/* ---------- build the form ---------- */
(function buildTimeOptions(){
  /* time options are built per order by czRebuildTimes() */
})();

function czRenderStyles(){
  const pr = parseCakePricing(cz.item);
  czEl('czStyles').className = 'cz-tiles';
  czEl('czStyles').innerHTML = cz.cfg.styles.filter(st => st.enabled !== false).map(st => {
    const avail = czStyleAvailable(st.id, pr);
    const flat = st.id === 'egg_free' || st.id === 'heart';
    const amt = st.id === 'egg_free' ? czEggCharge(pr, cz.cfg) : czStyleRate(st.id, pr, cz.cfg);
    const hint = !avail ? '(not offered)' : (amt > 0 ? `+${currency(amt)}${flat ? '' : '/kg'}` : '');
    return `<label class="cz-tile${avail ? '' : ' off'}"><input type="checkbox" value="${esc(st.id)}"${avail ? '' : ' disabled'}><span>${esc(st.label)}</span><span class="cz-rate">${esc(hint)}</span></label>`;
  }).join('');
  const note = czEl('czStyleNote');
  note.textContent = cz.cfg.styleNote || '';
  note.hidden = !cz.cfg.styleNote;
}
function czRenderWeights(){
  czEl('czWeights').innerHTML = cz.weights.map(w =>
    `<span class="cz-wcell"><button type="button" class="cz-pill" data-w="${w.id}" aria-pressed="false">${esc(w.label)}</button>${w.kg === 1.5 ? '<span class="w-cap">(Only for 2 Layer Cake)</span>' : ''}</span>`).join('');
}

/* Keeps checkboxes / pills / notes / prices in step with the choices (without rebuilding them,
   so keyboard focus is never lost). */
function czRefresh(){
  const pr = parseCakePricing(cz.item);
  const hasTwo = cz.styles.includes('two_layer');

  czEl('czStyles').querySelectorAll('input').forEach(i => { i.checked = cz.styles.includes(i.value); i.closest('.cz-tile').classList.toggle('on', i.checked); });
  const allowedStyles = czWeightStyles();
  czEl('czStyles').querySelectorAll('.cz-tile').forEach(t => {
    const inp = t.querySelector('input'), blocked = !!allowedStyles && !allowedStyles.includes(inp.value), notOffered = t.classList.contains('off');
    const locked = cz.weight === '1.5' && inp.value === 'two_layer' && !notOffered;   // 1.5 kg always comes as a Two Layer Cake
    inp.disabled = notOffered || blocked || locked;
    t.classList.toggle('blocked', blocked && !notOffered);
    t.classList.toggle('locked', locked);
  });
  const ruleText = czStyleRuleText(), styleNote = czEl('czStyleNote');
  styleNote.textContent = ''; styleNote.hidden = true;   // no extra message; blocked styles are greyed out
  czEl('czStyles').querySelectorAll('.cz-tile.blocked').forEach(t => { t.title = ruleText; });

  czEl('czWeights').querySelectorAll('.cz-pill').forEach(b => {
    const w = cz.weights.find(x => x.id === b.dataset.w);
    let why = '';
    if (w.needsTwoLayer && pr.twoLayer == null) why = 'Not offered for this cake';   // permanent, not a temporary lock
    if (w.id === 'small' && pr.small == null) why = 'Not offered for this cake';
    if (w.id === 'mini' && pr.mini == null) why = 'Not offered for this cake';
    b.disabled = !!why;
    b.title = why;
    b.setAttribute('aria-pressed', String(cz.weight === w.id));
  });

  // No message when a size is picked, except for 1.5 kg (always a Two Layer Cake)
  const wNote = cz.weight === '1.5' ? '1.5 kg is made as a Two Layer Cake.' : '';
  czEl('czWeightNote').textContent = wNote;
  czEl('czWeightNote').hidden = !wNote;

  // the "Note: please place your order … in advance" banner: the cake's own group, or Custom & Tiered once a layered / heart style is ticked
  const customStyle = cz.styles.some(id => CZ_CUSTOM_STYLES.includes(id));
  setLeadBanner(czEl('czLead'), (customStyle && leadNoteFor(cz.cfg.groups, 'custom')) || leadNoteFor(cz.cfg.groups, cz.item.group));

  document.querySelectorAll('.cz-dbtn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.method === cz.delivery)));
  const dNote = czEl('czDeliveryNote');
  const dl = cz.cfg.delivery;
  // Free-delivery notice: always visible, and tells the customer where this order stands once home delivery is chosen
  const banner = czEl('czFreeBanner'), minFree = Number(dl.freeMinOrder) || 0;
  if (minFree > 0){
    const pNow = czPrice(cz), prior = cz.preview ? [] : cartPrior();
    const orderTotal = pNow.total == null ? null : pNow.total + cartSum(prior);
    const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>';
    let cls = '', html = `<b>Free delivery only on orders of ${esc(currency(minFree))} and above.</b><small>Orders below ${esc(currency(minFree))} do not get free delivery.</small>`;
    if (cz.delivery === 'home' && orderTotal != null){
      if (orderTotal < minFree){ cls = 'warn'; html = `<b>Your order is ${esc(currency(orderTotal))}, below ${esc(currency(minFree))}, so free delivery does not apply.</b><small>Add ${esc(currency(minFree - orderTotal))} more (another cake or add-ons) to get free delivery within ${esc(dl.freeKm)} km.</small>`; }
      else { cls = 'good'; html = `<b>Your order is ${esc(currency(orderTotal))}. Free delivery within ${esc(dl.freeKm)} km applies.</b>`; }
    }
    banner.className = 'cz-free' + (cls ? ' ' + cls : '');
    banner.innerHTML = icon + `<div>${html}</div>`;
    banner.hidden = false;
    cz._freeHtml = cz.delivery === 'home' ? `<div class="cz-free${cls ? ' ' + cls : ''}">${icon}<div>${html}</div></div>` : '';
  } else { banner.hidden = true; cz._freeHtml = ''; }
  if (cz.short) czReuseRender();
  if (cz.delivery === 'home'){
    const minOrd = Number(dl.freeMinOrder) || 0;
    dNote.innerHTML = `<div><b>Home Delivery Charges:</b><ul><li>Free delivery within ${esc(dl.freeKm)} km${minOrd ? ` on orders of ${esc(currency(minOrd))} or more` : ''}.</li>${minOrd ? `<li><b>Below ${esc(currency(minOrd))}: no free delivery.</b></li>` : ''}<li>${esc(currency(dl.perKm))} per kilometre after ${esc(dl.freeKm)} km.</li></ul></div>`;
    dNote.hidden = false;
  } else { dNote.hidden = true; }

  const p = czPrice(cz);
  const parts = [cz.item.n + (p.qty > 1 ? ` × ${p.qty}` : '')];
  if (p.weight) parts.push(p.weight.label);
  if (cz.styles.length) parts.push(czSelectedStyleLabels().join(', '));
  czEl('czSumLine').textContent = p.weight ? parts.join('  |  ') : `${cz.item.n}  |  Choose a weight to see the price`;
  czEl('czCake').textContent = p.base == null ? '—' : (p.qty > 1 ? `${currency(p.base)} × ${p.qty} = ${currency(p.base * p.qty)}` : currency(p.base));
  czEl('czCharges').innerHTML = p.charges.map(ch => `<div><span>${esc(ch.label)}${p.qty > 1 ? ' × ' + p.qty : ''}</span><b>${esc(currency(ch.amount * p.qty))}</b></div>`).join('');
  czQtyUI();
  czRebuildTimes();
  czEl('czDel').textContent = currency(p.delivery);
  czEl('czTotal').textContent = p.total == null ? '—' : currency(p.total);
  const ok = czEl('czOk');
  if (cz.delivery === 'home'){
    ok.textContent = `Free within ${dl.freeKm} km${Number(dl.freeMinOrder) ? ` on orders of ${currency(dl.freeMinOrder)} or more` : ''}, then ${currency(dl.perKm)}/km. The exact delivery charge is confirmed on WhatsApp.`;
    ok.hidden = false;
  } else { ok.hidden = true; }
}

function openCustomise(catId, idx, previewItem, opts){
  opts = opts || {};
  const editing = opts.editIndex != null ? cartLoad()[opts.editIndex] : null;
  if (opts.editIndex != null && !editing) return;
  if (editing) catId = editing.data.catId;
  const item = editing ? editing.data.item : (previewItem || (STATE.products[catId] && STATE.products[catId][idx]));
  const cat = STATE.categories.find(c => c.id === catId) || (editing && editing.data.cat);
  if (!item || !cat) return;
  if (item.available === false && !previewItem && !editing){ toast('Sorry, this cake is currently unavailable.', 'warn'); return; }
  if (!previewItem && !editing){
    const st = stockOf(item);
    if (st === 0){ toast('Sorry, this cake is sold out.', 'warn'); return; }
    if (st != null && basketQtyOf(item, cartLoad().map((it, i) => ({ it, i }))) >= st){ toast(`You already have all ${st} of this cake in your order.`, 'warn'); return; }
  }
  if (!previewItem && !editing && cartLoad().length >= czMulti().maxCakes && cartLoad().length > 0){ toast(STATE.orderForm.texts.czMaxMsg, 'warn'); return; }
  // Work on a snapshot, so a staff edit made while the customer is ordering can't change prices mid-order.
  cz = {
    catId, idx, preview: !!previewItem, item: JSON.parse(JSON.stringify(item)), cat: {...cat},
    cfg: JSON.parse(JSON.stringify(STATE.orderForm)),
    addons: JSON.parse(JSON.stringify(STATE.addons)),
    weights: null, qty: 1, editIndex: opts.editIndex != null ? opts.editIndex : null,
    styles: [], weight: null, weightNotice: '', delivery: 'collection', allergy: 'no', addonSel: [], form: {}
  };
  cz.weights = czWeightList(cz.cfg);
  // From the second cake on, the short form is used: name, phone, address, delivery, date and time come from the first cake.
  const prior = czPriorEntries();
  cz.short = !previewItem && prior.length > 0 && !(cz.editIndex === 0);
  cz.base = cz.short ? prior[0].it.data : null;
  if (cz.short){ cz.delivery = cz.base.delivery || 'collection'; }
  applyTexts(cz.cfg.texts);
  czEl('czTitle').textContent = cz.short ? cz.cfg.texts.czShortTitle : cz.cfg.title;
  czEl('czSub').textContent = cz.short ? cz.cfg.texts.czShortHelp : cz.cfg.subtitle;
  const tone = assignTone(catId, item.n);
  czEl('czThumb').innerHTML = item.img ? photoSlot(item.img, tone, '', false, item.n) : '';
  czEl('czThumb').hidden = !item.img;   // no photo yet: just the name and price
  czEl('czItemName').textContent = item.n;
  czEl('czItemFrom').textContent = 'From ' + currency(item.p);

  const date = czEl('czDate'); date.value = '';
  czEl('czTime').value = '';
  ['czMessage','czSpecial','czName','czPhone','czAddress','czAllergyText'].forEach(id => { czEl(id).value = ''; });
  czEl('czMessageCount').textContent = '0/100'; czEl('czSpecialCount').textContent = '0/200';
  document.querySelectorAll('input[name="czMsgOpt"]').forEach(r => { r.checked = false; });   // the customer must choose Yes or No
  czEl('czMessageWrap').hidden = true;
  document.querySelector('input[name="czAllergy"][value="no"]').checked = true;
  czEl('czAllergyText').disabled = true;
  document.querySelectorAll('#customiseModal .cz-err').forEach(e => { e.classList.remove('show'); e.textContent = ''; });

  czEl('czErr-reuse').classList.remove('show'); czEl('czErr-reuse').textContent = '';
  cz._clk = null;
  czRenderStyles(); czRenderWeights();
  if (editing) czRestore(editing.data);
  else if (opts.carry) czRestorePersonal(opts.carry);
  czLayout(); czPrevRender(); czClosePops();
  czRefresh();
  if (editing || opts.carry){ czEl('czDate').value = (editing ? editing.data.form : opts.carry.form).date || ''; cz._timeSig = null; czRebuildTimes(); czEl('czTime').value = (editing ? editing.data.form : opts.carry.form).time || ''; czRefresh(); }
  czEl('czScroll').scrollTop = 0;
  czSetPhoto(); czStepUI(1); czDateMark(); czCartNoteRender();
  openModal(customiseModal);
  window.scrollTo(0, 0);
}

/* ---------- several cakes: short form, quantity, earlier-cake preview, editing ---------- */
function czLayout(){   // which sections show, and their numbers
  document.querySelectorAll('#customiseModal [data-full="1"]').forEach(sec => { sec.hidden = !!cz.short; });
  czEl('czSecQty').hidden = !czQtyAllowed(cz);
  document.querySelectorAll('#customiseModal .cz-sec:not([hidden]) .cz-num').forEach((n, i) => { n.textContent = i + 1; });
  czEl('czReuse').hidden = !cz.short;
  if (cz.short) czReuseRender();
}
function czReuseRender(){
  const b = cz.base, f = b.form || {};
  const bits = [f.name, f.phone, b.delivery === 'home' ? 'Home Delivery' : 'Takeaway / Collection', [czDateLabel(f.date), f.time].filter(Boolean).join(', ')].filter(Boolean);
  const box = czEl('czReuse');
  box.innerHTML = `<div>Using the same details as your first cake: <b>${esc(bits.join(' · '))}</b>${b.delivery === 'home' && f.address ? `<br>Deliver to: ${esc(f.address)}` : ''}</div>${cz._freeHtml || ''}`;
}
function czQtyUI(){
  const m = czMulti(cz), max = czQtyMaxFor(cz), left = czStockLeft(cz); cz.qty = czQtyOf(cz);
  czEl('czQtyVal').textContent = cz.qty;
  czEl('czQtyMinus').disabled = cz.qty <= 1;
  czEl('czQtyPlus').disabled = cz.qty >= max;
  const n = czEl('czQtyNote');
  n.textContent = left !== Infinity && left <= m.maxQty ? (cz.qty >= max ? `Only ${left} left, so this is the most you can order.` : `Only ${left} left.`)
    : (cz.qty >= max ? `You can order up to ${m.maxQty} of one cake here. For more, please ask us on WhatsApp.` : '');
  n.hidden = !n.textContent;
}
czEl('czQtyMinus').addEventListener('click', () => { if (cz){ cz.qty = Math.max(1, czQtyOf(cz) - 1); czRefresh(); } });
czEl('czQtyPlus').addEventListener('click', () => { if (cz){ cz.qty = Math.min(czQtyMaxFor(cz), czQtyOf(cz) + 1); czRefresh(); } });

function czPrevRender(){   // cards for the cakes already in the order; tap one to edit it
  const box = czEl('czPrev'), list = cz.preview ? [] : czPriorEntries();
  box.hidden = !list.length;
  if (!list.length){ box.innerHTML = ''; return; }
  box.innerHTML = `<div class="cz-prev-h">${esc(cz.cfg.texts.czPrevHeading)}</div>` + list.map(({ it, i }) => {
    const d = it.data, w = (d.weightLabel || ''), src = d.item.img || (d.cat && d.cat.image) || '';
    return `<div class="cz-prev-row"><button type="button" class="cz-prev-card" data-edit="${i}">${src ? `<img src="${esc(src)}" alt="">` : ''}<div><b>${esc(cartLabel(it))}</b><span>${esc([w, ...(d.styleLabels || [])].filter(Boolean).join(' · '))} · ${esc(currency(it.total))}</span><br><em>Tap to edit</em></div></button>${cz.editIndex == null ? `<button type="button" class="cz-prev-rm" data-rm="${i}">Remove this cake</button>` : ''}</div>`;
  }).join('');
}
const czDirty = () => !!(cz && !cz.preview && (cz.weight || cz.styles.length || cz.addonSel.length));
czEl('czPrev').addEventListener('click', e => {
  if (!cz) return;
  const ed = e.target.closest('[data-edit]'), rm = e.target.closest('[data-rm]');
  if (ed){
    if (czDirty() && !confirm('Edit this cake? What you have chosen for the current cake will be cleared.')) return;
    openCustomise(null, null, null, { editIndex: Number(ed.dataset.edit) });
  } else if (rm){
    if (!confirm('Remove this cake from your order?')) return;
    const items = cartLoad(), gone = items.splice(Number(rm.dataset.rm), 1)[0];
    cartSave(items);
    cz.cartSnapshot = null;
    if (!items.length){ const c = cz; openCustomise(c.catId, c.idx, c.preview ? c.item : null, { carry: gone.data }); return; }   // back to the full form, details kept
    const keep = { weight: cz.weight, styles: cz.styles.slice(), qty: cz.qty };
    const c = cz; openCustomise(c.catId, c.idx, null, {});
    Object.assign(cz, keep); czRefresh();
    toast('Cake removed from your order.');
  }
});
function czRestorePersonal(d){   // name, phone, address, delivery (date and time are set after the time list is built)
  const f = d.form || {};
  cz.delivery = d.delivery || 'collection';
  czEl('czName').value = f.name || ''; czEl('czPhone').value = f.phone || ''; czEl('czAddress').value = f.address || '';
}
function czRestore(d){   // put a saved cake back in the form
  cz.weight = d.weight; cz.styles = (d.styles || []).slice(); cz.qty = d.qty || 1; cz.allergy = d.allergy || 'no';
  cz.addonSel = JSON.parse(JSON.stringify(d.addonSel || []));
  czRestorePersonal(d);
  const f = d.form || {};
  czEl('czSpecial').value = f.special || ''; czEl('czSpecialCount').textContent = `${(f.special || '').length}/200`;
  document.querySelectorAll('input[name="czMsgOpt"]').forEach(r => { r.checked = r.value === f.msgOpt; });
  czEl('czMessageWrap').hidden = f.msgOpt !== 'yes';
  czEl('czMessage').value = f.message || ''; czEl('czMessageCount').textContent = `${(f.message || '').length}/100`;
  document.querySelectorAll('input[name="czAllergy"]').forEach(r => { r.checked = r.value === cz.allergy; });
  czEl('czAllergyText').disabled = cz.allergy !== 'yes'; czEl('czAllergyText').value = f.allergyText || '';
}
function czBackToMenu(){   // the menu is what opens after adding another cake
  if (CAKE_PAGE) return leaveCakePage();   // closes this cake tab; the menu tab is already open behind it
  closeCustomise();
  if (history.replaceState) history.replaceState(null, '', location.pathname + location.search + '#menu');
  const m = document.getElementById('menu'); if (m) m.scrollIntoView({ behavior:'smooth' });
}
const HOME_FLAG = 'biscotti_home';
function goHome(){   // after an order is sent, the site starts again from the top of the home page
  try{ localStorage.setItem(HOME_FLAG, String(Date.now())); }catch(_){}
  if (CAKE_PAGE){ window.close(); setTimeout(() => { location.href = location.pathname; }, 250); return; }
  try{ closeModal(addonsModal); closeModal(customiseModal); closeModal(czEl('cartModal')); }catch(_){}
  if (cz) closeCustomise();
  if (history.replaceState) history.replaceState(null, '', location.pathname);
  window.scrollTo(0, 0);
}
window.addEventListener('storage', e => {   // other open tabs of the site follow
  if (e.key !== HOME_FLAG || CAKE_PAGE) return;
  try{ closeModal(czEl('cartModal')); }catch(_){}
  if (history.replaceState) history.replaceState(null, '', location.pathname);
  window.scrollTo(0, 0);
});
let czSending = false;
/* Takes the cakes out of stock first (so two people cannot buy the last one), then opens WhatsApp. */
async function czDispatch({ msg, imgSrc, items, total }){
  if (czSending) return false;
  czSending = true;
  const win = window.open('about:blank', '_blank');   // opened at the tap; sent to WhatsApp once the stock check is done
  try{
    const lines = items.map(i => ({ id: i.data.item.id, qty: i.qty || 1 }));
    if (BACKEND_AVAILABLE && lines.every(l => l.id != null)){
      const f = items[0].data.form || {};
      try{
        await apiFetch('/cake-orders', { method:'POST', headers:{ 'Content-Type':'application/json' },
          body: JSON.stringify({ items: lines, contact: { name: f.name, phone: f.phone }, summary: msg.replace(/\*/g, ''), total }) });
      }catch(err){
        if (err.status === 409){ if (win) win.close(); toast(err.message, 'warn', 8000); refreshMenu(true); return false; }
        /* the server could not be reached: do not stop the customer from ordering */
      }
    }
    sendWhatsappEnquiry(msg, imgSrc, win);
    return true;
  } finally { czSending = false; }
}
function closeCustomise(){ closeModal(customiseModal); closeModal(addonsModal); cz = null;
  if (INLINE_PAGE){ INLINE_PAGE = false; document.documentElement.classList.remove('cake-page'); window.scrollTo(0, INLINE_Y); } }

/* ---------- interactions ---------- */
czEl('czStyles').addEventListener('change', e => {
  const input = e.target.closest('input[type="checkbox"]');
  if (!input || !cz) return;
  const id = input.value;
  cz.styles = cz.styles.filter(s => s !== id);
  if (input.checked){
    cz.styles.push(id);
    // a cake is either two-layer or tiered, never both
    if (id === 'two_layer') cz.styles = cz.styles.filter(s => s !== 'tier');
    if (id === 'tier') cz.styles = cz.styles.filter(s => s !== 'two_layer');
  }
  cz.weightNotice = '';
  if (cz.weight === '1.5' && !cz.styles.includes('two_layer')) cz.styles.unshift('two_layer');   // stays on for 1.5 kg
  czRefresh();
});
czEl('czWeights').addEventListener('click', e => {
  const btn = e.target.closest('.cz-pill');
  if (!btn || btn.disabled || !cz) return;
  cz.weight = btn.dataset.w;
  cz.weightNotice = '';
  const aw = czWeightStyles();
  if (aw) cz.styles = cz.styles.filter(id => aw.includes(id));   // drop styles this size does not allow
  if (cz.weight === '1.5' && czStyleAvailable('two_layer', parseCakePricing(cz.item))){
    cz.styles = cz.styles.filter(id => id !== 'tier');
    if (!cz.styles.includes('two_layer')) cz.styles.unshift('two_layer');   // 2 layer is the default for 1.5 kg
  }
  czEl('czErr-weight').classList.remove('show');
  czRefresh();
});
document.querySelectorAll('.cz-dbtn').forEach(b => b.addEventListener('click', () => {
  if (!cz) return;
  cz.delivery = b.dataset.method;
  czEl('czErr-address').classList.remove('show');
  czRefresh();
}));
document.querySelectorAll('input[name="czAllergy"]').forEach(r => r.addEventListener('change', () => {
  if (!cz) return;
  cz.allergy = document.querySelector('input[name="czAllergy"]:checked').value;
  const t = czEl('czAllergyText');
  t.disabled = cz.allergy !== 'yes';
  if (cz.allergy === 'yes') t.focus(); else t.value = '';
  czEl('czErr-allergy').classList.remove('show');
}));
document.querySelectorAll('input[name="czMsgOpt"]').forEach(r => r.addEventListener('change', () => {
  if (!cz) return;
  const yes = document.querySelector('input[name="czMsgOpt"]:checked').value === 'yes';
  czEl('czMessageWrap').hidden = !yes;
  if (yes) czEl('czMessage').focus(); else { czEl('czMessage').value = ''; czEl('czMessageCount').textContent = '0/100'; }
  czEl('czErr-message').classList.remove('show');
}));
[['czMessage','czMessageCount',100],['czSpecial','czSpecialCount',200]].forEach(([id, counter, max]) => {
  czEl(id).addEventListener('input', () => { czEl(counter).textContent = `${czEl(id).value.length}/${max}`; });
});
czEl('czClose').addEventListener('click', closeCustomise);
czEl('czClose').addEventListener('click', () => { if (CAKE_PAGE) leaveCakePage(); });
const czDateMark = () => czEl('czDate').closest('.cz-field').classList.toggle('empty-date', !czEl('czDate').value);
const czDateChanged = strict => { czDateMark(); if (cz){ czEl('czErr-date').classList.remove('show'); czRebuildTimes(strict); } };
czEl('czDate').addEventListener('change', () => czDateChanged(true));
czEl('czDate').addEventListener('input', () => czDateChanged(false));   // some phones only send "input" until the picker closes
czEl('czTime').addEventListener('change', () => czEl('czErr-date').classList.remove('show'));

function czCollect(){
  const v = id => czEl(id).value.trim();
  const mo = document.querySelector('input[name="czMsgOpt"]:checked');
  cz.form = { date: czEl('czDate').value, time: czEl('czTime').value, msgOpt: mo ? mo.value : '', message: mo && mo.value === 'yes' ? v('czMessage') : '', special: v('czSpecial'),
              name: v('czName'), phone: v('czPhone'), address: v('czAddress'), allergyText: v('czAllergyText') };
  if (cz.short){ const b = cz.base.form || {}; Object.assign(cz.form, { date: b.date, time: b.time, name: b.name, phone: b.phone, address: b.address }); }   // reused from the first cake
}
function czValidate(){
  document.querySelectorAll('#customiseModal .cz-err').forEach(e => { e.classList.remove('show'); e.textContent = ''; });
  czCollect();
  const f = cz.form;
  const fail = (key, msg) => { const el = czEl('czErr-' + key); el.textContent = msg; el.classList.add('show'); };
  if (!cz.weight) fail('weight', 'Please choose a cake weight.');
  if (cz.short){
    const when = [czDateLabel(f.date), f.time].filter(Boolean).join(', ');
    if (!/^\d+:\d+ (AM|PM)$/.test(f.time || '') || !f.date) fail('reuse', 'Please tap your first cake above and choose its date and time.');
    else if (czSlotDT(new Date(f.date + 'T00:00'), f.time) < czEarliest()) fail('reuse', `This cake needs at least ${czLeadHours()} hours' notice, so ${when} is too soon. Tap your first cake above to choose a later date or time.`);
  } else {
    if (!f.date) fail('date', 'Please choose your preferred date.');
    else if (!f.time) fail('date', 'Please choose your preferred time.');
    else if (f.date && f.time && czSlotDT(new Date(f.date + 'T00:00'), f.time) < czEarliest()) fail('date', `Please choose a time at least ${czLeadHours()} hours from now for this cake.`);
    else if (f.date && f.date < czEl('czDate').min) fail('date', 'Please choose an available date.');
    else if (cz.editIndex === 0){   // the first cake's date and time are shared by the other cakes, so they must still suit those too
      const tight = czPriorEntries().find(e => czSlotDT(new Date(f.date + 'T00:00'), f.time) < new Date(Date.now() + (Number(e.it.leadH) || 0) * 3600000));
      if (tight) fail('date', `Your other cake (${tight.it.name}) needs at least ${tight.it.leadH} hours' notice. Please choose a later date or time.`);
    }
    const digits = f.phone.replace(/\D/g, '');
    if (f.name.length < 2) fail('contact', 'Please enter your full name.');
    else if (digits.length < 7 || digits.length > 15) fail('contact', 'Please enter a valid contact number.');
  }
  if (!f.msgOpt) fail('message', 'Please choose Yes or No for the message on the cake.');
  else if (f.msgOpt === 'yes' && !f.message) fail('message', 'Please type the message you want on the cake.');
  if (cz.allergy === 'yes' && !f.allergyText) fail('allergy', 'Please tell us about the allergy or dietary requirement.');
  if (!cz.short && cz.delivery === 'home' && !f.address) fail('address', 'Please enter your delivery address for home delivery.');
  const first = document.querySelector('#customiseModal .cz-err.show');
  if (first){ first.scrollIntoView({ block:'center', behavior:'smooth' }); return false; }
  return true;
}
czEl('czNext').addEventListener('click', () => {
  if (!cz || !czValidate()) return;
  if (!cz.addons.length){ czFinish(); return; }   // staff removed every add-on: nothing to offer
  openAddons();
});

/* ---------- add-ons step ---------- */
/* ---------- page chrome: cake photo, step bar, back button / browser back ---------- */
function czSetPhoto(){
  const src = cz.item.img || (cz.cat && cz.cat.image) || '';
  const box = czEl('czPhoto'), img = box.querySelector('img');
  img.onerror = () => box.classList.add('nophoto');
  img.alt = cz.item.n;
  if (src){ box.classList.remove('nophoto'); img.src = src; } else box.classList.add('nophoto');
}
function czStepUI(n){
  czEl('pbTitle').textContent = n === 1 ? 'Cake details' : 'Add-ons & WhatsApp';
  czEl('pbSub').textContent = `Step ${n} of 2`;
  czEl('pbProg').style.width = n === 1 ? '50%' : '100%';
}
const waPhotoLink = absUrl;
function showDetailsStep(){ closeModal(addonsModal); openModal(customiseModal); czStepUI(1); window.scrollTo(0, 0); }
czEl('pageBack').addEventListener('click', () => { czEl(addonsModal.classList.contains('open') ? 'aoClose' : 'czClose').click(); });
window.addEventListener('popstate', () => { if (cz && addonsModal.classList.contains('open')) showDetailsStep(); });
function openAddons(){
  czEl('aoTitle').textContent = cz.cfg.addonsTitle;
  czEl('aoSub').textContent = cz.cfg.addonsSubtitle;
  const note = czEl('aoNote'); note.textContent = cz.cfg.addonsNote || ''; note.hidden = !cz.cfg.addonsNote;
  aoRenderGrid();
  aoRefresh();
  closeModal(customiseModal);
  openModal(addonsModal);
  addonsModal.querySelector('.cz-scroll').scrollTop = 0;
  czStepUI(2); window.scrollTo(0, 0);
  if (document.documentElement.classList.contains('cake-page')){ try{ history.pushState({ biscottiStep: 2 }, ''); }catch(_){} }
}
function aoRefresh(){
  const p = czPrice(cz), prior = cz.preview ? [] : cartPrior();
  czEl('aoAmount').textContent = p.total == null ? '—' : currency(p.total + cartSum(prior));
  const m = czMulti(cz), editing = cz.editIndex != null, full = prior.length + 1 >= m.maxCakes;
  czEl('aoMore').hidden = !!cz.preview || editing || full;
  czEl('aoGo').hidden = editing; czEl('aoSave').hidden = !editing;
  const mm = czEl('aoMaxMsg'); mm.textContent = cz.cfg.texts.czMaxMsg; mm.hidden = !(full && m.maxCakes > 1 && !cz.preview && !editing);
  document.querySelector('.ao-amount-sub').textContent = prior.length ? `(All ${prior.length + 1} cakes in this order, with add-ons)` : '(Including cake price and selected charges)';
  const src = cz.item.img || (cz.cat && cz.cat.image) || '';
  const styles = czSelectedStyleLabels();
  czEl('aoCake').innerHTML = `${src ? `<img src="${esc(src)}" alt="">` : ''}<div><b>${esc(cz.item.n + (p.qty > 1 ? ' × ' + p.qty : ''))}</b><span>${esc([p.weight && p.weight.label, ...styles].filter(Boolean).join(' · '))}</span></div>`;
}
/* ---------- add-ons: tap one, then choose its colour / options and quantity ---------- */
const aoDialog = czEl('aoDialog');
const AO_NOTE = 'Note: Order at least 24 hours in advance. Pre-booking only.';
let aoCur = null;
const aoOpts = a => (Array.isArray(a.options) ? a.options : []).filter(g => g && Array.isArray(g.values) && g.values.length);
const aoValOk = v => v.available !== false && v.count !== 0;   // count: items in stock (null = no limit, 0 = sold out)
const aoInStock = a => a.available !== false && (a.stock == null || Number(a.stock) > 0);   // staff on/off switch, then stock
const aoAvailable = a => aoInStock(a) && aoOpts(a).every(g => g.values.some(aoValOk));
function aoMax(a, opts){   // most the customer can order, from the add-on's stock and the chosen option's stock
  let m = 20;
  if (a.stock != null) m = Math.min(m, Number(a.stock));
  aoOpts(a).forEach(g => { const v = g.values.find(x => x.label === (opts || {})[g.name]); if (v && v.count != null) m = Math.min(m, Number(v.count)); });
  return Math.max(1, m);
}
const aoSel = id => (cz.addonSel || []).find(s => String(s.id) === String(id));
function aoSelText(s){
  const parts = Object.values(s.opts || {});
  return `${s.qty > 1 ? s.qty + ' × ' : ''}${parts.join(' · ')}`.trim() || 'Added';
}
function aoRenderGrid(){
  czEl('aoGrid').innerHTML = cz.addons.map(a => {
    const s = aoSel(a.id), ok = aoAvailable(a);
    return `<button type="button" class="ao-card${s ? ' on' : ''}${ok ? '' : ' off'}" data-id="${esc(a.id)}"${ok ? '' : ' disabled'}>
      <div class="ao-img">${photoSlot(a.image, 'signature', '', false, a.name)}</div>
      <div class="ao-body"><div class="ao-name">${esc(a.name)}</div>
        <div class="ao-pick"><span class="ao-price">+ ${esc(currency(a.price))}</span>${s ? `<span class="ao-chosen">✓ ${esc(aoSelText(s))}</span>` : (ok ? '<span class="ao-choose">Add</span>' : '<span class="ao-chosen off">Unavailable</span>')}</div>
        ${a.note ? `<div class="ao-prebook">${esc(a.note)}</div>` : ''}</div></button>`;
  }).join('');
}
function aoDialogRender(){
  const { a, opts } = aoCur;
  const max = aoMax(a, opts);
  aoCur.qty = Math.min(aoCur.qty, max);
  const qty = aoCur.qty;
  czEl('aoDlgBody').innerHTML = `
    <div class="ao-dlg-img">${photoSlot(a.image, 'signature', '', false, a.name, true)}</div>
    <h3 class="ao-dlg-name">${esc(a.name)}</h3><div class="ao-dlg-price">${esc(currency(a.price))} <small>each</small></div>
    ${aoOpts(a).map((g, gi) => `<div class="ao-grp"><div class="ao-grp-h">${esc(g.name)}${opts[g.name] ? `<b>${esc(opts[g.name])}</b>` : ''}</div><div class="ao-chips">${g.values.map((v, vi) => {
      const av = aoValOk(v), on = opts[g.name] === v.label;
      return `<button type="button" class="ao-chip${on ? ' on' : ''}${av ? '' : ' off'}" data-g="${gi}" data-v="${vi}" aria-pressed="${on}"${av ? '' : ' disabled'}>${g.swatch && v.hex ? `<i style="background:${esc(v.hex)}"></i>` : ''}${esc(v.label)}${av ? '' : '<em>Unavailable</em>'}</button>`; }).join('')}</div></div>`).join('')}
    <div class="ao-grp"><div class="ao-grp-h">Quantity</div><div class="ao-qty"><button type="button" data-q="-1" aria-label="Decrease quantity"${qty <= 1 ? ' disabled' : ''}>&minus;</button><output>${qty}</output><button type="button" data-q="1" aria-label="Increase quantity"${qty >= max ? ' disabled' : ''}>+</button></div></div>
    ${max < 20 ? `<span class="ao-left">Only ${max} left</span>` : ''}${a.note ? `<div class="ao-dlg-note">${esc(a.note)}</div>` : ''}<div class="ao-dlg-err" id="aoDlgErr" hidden></div>`;
  czEl('aoDlgTotal').textContent = currency((Number(a.price) || 0) * qty);
  czEl('aoDlgAdd').textContent = aoSel(a.id) ? 'Update' : 'Add to order';
  czEl('aoDlgRemove').hidden = !aoSel(a.id);
}
function aoOpen(id){
  const a = cz.addons.find(x => String(x.id) === String(id));
  if (!a || !aoAvailable(a)) return;
  const s = aoSel(id), opts = {};
  if (s) aoOpts(a).forEach(g => { const v = g.values.find(x => x.label === s.opts[g.name] && aoValOk(x)); if (v) opts[g.name] = v.label; });
  aoCur = { a, qty: s ? s.qty : 1, opts };
  aoDialogRender(); openModal(aoDialog);
}
czEl('aoGrid').addEventListener('click', e => { const c = e.target.closest('.ao-card'); if (c && cz && !c.disabled) aoOpen(c.dataset.id); });
aoDialog.addEventListener('click', e => {
  if (e.target === aoDialog || e.target.closest('#aoDlgClose')) return closeModal(aoDialog);
  if (!aoCur) return;
  const chip = e.target.closest('.ao-chip');
  if (chip){ const g = aoOpts(aoCur.a)[Number(chip.dataset.g)]; aoCur.opts[g.name] = g.values[Number(chip.dataset.v)].label; return aoDialogRender(); }
  const q = e.target.closest('[data-q]');
  if (q){ aoCur.qty = Math.min(aoMax(aoCur.a, aoCur.opts), Math.max(1, aoCur.qty + Number(q.dataset.q))); return aoDialogRender(); }
  const id = String(aoCur.a.id);
  if (e.target.closest('#aoDlgRemove')){ cz.addonSel = cz.addonSel.filter(s => String(s.id) !== id); closeModal(aoDialog); aoRenderGrid(); aoRefresh(); return; }
  if (e.target.closest('#aoDlgAdd')){
    const missing = aoOpts(aoCur.a).find(g => !aoCur.opts[g.name]);
    if (missing){ const err = czEl('aoDlgErr'); err.textContent = `Please choose a ${missing.name.toLowerCase()}.`; err.hidden = false; return; }
    cz.addonSel = cz.addonSel.filter(s => String(s.id) !== id).concat({ id, qty: aoCur.qty, opts: { ...aoCur.opts } });
    closeModal(aoDialog); aoRenderGrid(); aoRefresh();
  }
});
czEl('aoClose').addEventListener('click', () => {   // back, nothing lost
  if (!cz) return;
  if (history.state && history.state.biscottiStep === 2) history.back(); else showDetailsStep();
});
czEl('aoMore').addEventListener('click', () => {
  if (!cz || cz.preview) return;
  const items = [...cartPrior(), czCartItem()];
  if (items.length > czMulti(cz).maxCakes) return;
  cz.cartSnapshot = null;
  cartSave(items);
  toast(`Cake added. ${items.length} cake${items.length > 1 ? 's' : ''} in your order. Choose your next cake.`);
  czBackToMenu();
});
czEl('aoSave').addEventListener('click', () => { if (cz) czSaveEdit(); });
async function cartSendAll(){
  const items = cartLoad(); if (!items.length) return;
  const ok = await czDispatch({ msg: waMultiMessage(items), imgSrc: null, items, total: cartSum(items) });
  if (!ok) return;
  cartSave([]); toast('Opening WhatsApp\u2026'); goHome();
}
czEl('cartBarSend').addEventListener('click', cartSendAll);
czEl('cartBarClear').addEventListener('click', () => { if (confirm('Remove the cakes you added to this order?')) cartSave([]); });
document.addEventListener('click', e => { if (e.target.id === 'czCartClear' && cz){ cartSave([]); cz.cartSnapshot = null; czCartNoteRender(); czRefresh(); } });
cartRender();
window.addEventListener('storage', e => { if (e.key === CART_KEY) cartRender(); });
czEl('aoSkip').addEventListener('click', () => { if (!cz) return; cz.addonSel = []; czFinish(); });
czEl('aoGo').addEventListener('click', () => { if (cz) czFinish(); });

/* ---------- the WhatsApp message ---------- */
function czPersonalLines(f, delivery){   // who, where, when: asked once per order
  const home = delivery === 'home', when = [czDateLabel(f.date), f.time].filter(Boolean).join(', ');
  return ['Personal details:', `1. Name: ${czOneLine(f.name)}`, `2. Contact number: ${czOneLine(f.phone)}`,
    `3. Delivery address: ${f.address ? czOneLine(f.address) : 'Not provided'}`,
    `Delivery method: ${home ? 'Home Delivery' : 'Takeaway / Collection'}`, `Date and time: ${when || 'Not specified'}`];
}
function czBlockLines(c, withPersonal = true){   // everything about one cake, from its style to its estimated total
  const f = c.form, p = czPrice(c), home = c.delivery === 'home';
  const styles = czSelectedStyleLabels(c);
  const when = [czDateLabel(f.date), f.time].filter(Boolean).join(', ');
  const picked = (c.addonSel || []).map(s => ({ s, a: c.addons.find(x => String(x.id) === String(s.id)) })).filter(x => x.a);
  const L = [];
  L.push(`Cake style: ${styles.length ? waBold(styles.join(', ')) : waBold('Standard')}`);
  L.push(`Weight: ${waBold(czOneLine(p.weight.label))}`);
  if (p.qty > 1) L.push(`Quantity: ${waBold(p.qty + ' identical cakes')}`);
  L.push(`Message on cake: ${f.msgOpt === 'yes' && f.message ? 'Yes - ' + czOneLine(f.message) : 'No'}`);
  L.push(`Additional request: ${f.special ? czOneLine(f.special) : 'None'}`);
  L.push('');
  L.push(`⚠️ ${waBold('ALLERGEN INFORMATION')} ⚠️`);
  L.push(c.allergy === 'yes' ? `🚨 ${waBold('ALLERGY / DIETARY REQUIREMENT:')} ${czOneLine(f.allergyText).toUpperCase()}` : `✅ ${waBold('No allergies')} reported`);
  L.push('');
  if (picked.length){
    L.push('Add-ons:');
    picked.forEach(({ s, a }) => {
      const o = Object.entries(s.opts || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
      L.push(`- ${czOneLine(a.name)}${o ? ' (' + czOneLine(o) + ')' : ''} × ${s.qty} = ${currency((Number(a.price) || 0) * s.qty)}`);
    });
  } else L.push('Add-ons: None');
  L.push('');
  const q = p.qty, each = v => q > 1 ? `${currency(v)} each × ${q} = ${currency(v * q)}` : currency(v);
  L.push(`Cake price: ${each(p.base)}`);
  p.charges.forEach(ch => L.push(`${ch.label}: ${each(ch.amount)}`));
  if (p.addonsTotal > 0) L.push(`Add-ons total: ${currency(p.addonsTotal)}`);
  L.push(`Estimated total: ${currency(p.total)}${home ? ' (home delivery charge, if any, to be confirmed)' : ''}`);
  return L;
}
function czCartItem(){   // the cake being ordered now, in the form kept in the basket
  const c = cz, p = czPrice(c), src = c.item.img || (c.cat && c.cat.image) || '';
  const keepImg = v => (v && !String(v).startsWith('data:')) ? v : '';   // never store big inline images in the basket
  return { name: czOneLine(c.item.n), cat: czOneLine(c.cat.name), qty: p.qty, total: p.total || 0, home: c.delivery === 'home',
           leadH: czLeadHours(), lines: czBlockLines(c, false), photo: waPhotoLink(src),
           data: { catId: c.catId, cat: { id: c.cat.id, name: c.cat.name, image: keepImg(c.cat.image) },
                   item: { ...c.item, img: keepImg(c.item.img) }, weight: c.weight, weightLabel: p.weight ? p.weight.label : '', styles: c.styles.slice(),
                   styleLabels: czSelectedStyleLabels(c), qty: p.qty, delivery: c.delivery, allergy: c.allergy,
                   addonSel: JSON.parse(JSON.stringify(c.addonSel || [])), form: { ...c.form } } };
}
function waMultiMessage(items){   // one WhatsApp message for several cakes
  const L = [`Hi Biscotti! I'd like to enquire about ${items.length} cake${items.length > 1 ? 's' : ''}:`, ''];
  const first = items[0].data;   // name, number, delivery, date and time are given once, from the first cake, after the cakes
  items.forEach((it, i) => {
    L.push(`${waBold('Cake ' + (i + 1))}: ${waBold(cartLabel(it))} from your ${it.cat}`);
    L.push(...it.lines);
    if (it.photo) L.push(`Cake photo: ${it.photo}`);
    L.push('');
  });
  const total = cartSum(items);
  L.push(`${waBold('Estimated total for all ' + items.length + ' cakes')}: ${currency(total)}`, '', ...czPersonalLines(first.form, first.delivery));
  const dl = (cz && cz.cfg || STATE.orderForm).delivery, minFree = Number(dl && dl.freeMinOrder) || 0;
  if (minFree && items[0].home && total < minFree) L.push(`Delivery note: the order is below ${currency(minFree)}, so free delivery does not apply.`);
  return L.join('\n');
}
function czBuildMessage(prior){
  const c = cz, p = czPrice(c);
  if (prior && prior.length) return waMultiMessage([...prior, czCartItem()]);
  // the cake and its details come first, then the person's own details
  const L = [`Hi Biscotti! I'd like to enquire about this cake:`, '', `${waBold(czOneLine(c.item.n) + (p.qty > 1 ? ' × ' + p.qty : ''))} from your ${czOneLine(c.cat.name)}`];
  L.push(...czBlockLines(c, false));
  const photo = absUrl(c.item.img || (c.cat && c.cat.image));
  if (photo) L.push(`Cake photo: ${photo}`);
  L.push('', ...czPersonalLines(c.form, c.delivery));
  const dl = c.cfg.delivery, minFree = Number(dl && dl.freeMinOrder) || 0;
  if (minFree && c.delivery === 'home' && p.total != null && p.total < minFree) L.push(`Delivery note: the order is below ${currency(minFree)}, so free delivery does not apply.`);
  return L.join('\n');
}
function czSaveEdit(){   // changes to a cake already in the order
  czCollect();
  const items = cartLoad(), it = czCartItem();
  if (!items[cz.editIndex]) return;
  items[cz.editIndex] = it;
  if (cz.editIndex === 0){   // the shared details follow the first cake
    items.forEach((o, i) => { if (i){ o.home = it.home; o.data.delivery = it.data.delivery; Object.assign(o.data.form, { name: it.data.form.name, phone: it.data.form.phone, address: it.data.form.address, date: it.data.form.date, time: it.data.form.time }); } });
  }
  cartSave(items);
  toast('Changes saved. Your order is updated.');
  czBackToMenu();
}
async function czFinish(){
  if (cz.editIndex != null) return czSaveEdit();
  const prior = cz.preview ? [] : cartPrior();
  cz.cartSnapshot = prior.length ? prior : null;   // kept so the same page can resend the whole order
  const msg = czBuildMessage(prior);
  if (cz.preview){   // staff testing the calculator from Edit Cake: show the message, send nothing
    closeCustomise();
    alert('PREVIEW ONLY — nothing was sent to WhatsApp.\n\nThis is the message a customer would send:\n\n' + msg);
    return;
  }
  const item = cz.item;
  // the cake's own photo (added by staff), if it has one; otherwise just the text
  const imgSrc = item.img || (cz.cat && cz.cat.image) || null;
  const all = [...prior, czCartItem()];
  const ok = await czDispatch({ msg, imgSrc: null, items: all, total: cartSum(all) });   // the photo link(s) are already inside the message, under each cake
  if (!ok) return;
  cartSave([]);
  toast('Opening WhatsApp\u2026');
  goHome();
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !cz) return;
  if (addonsModal.classList.contains('open')){ closeModal(addonsModal); openModal(customiseModal); }
  else if (customiseModal.classList.contains('open')) closeCustomise();
});

/* ============================================================
   STAFF: edit the order form + add-ons (wording, prices, photos)
   ============================================================ */
const orderFormModal = czEl('orderFormModal');
const orderFormForm = czEl('orderFormForm');
const OF_STYLE_HAS_PRICE = { heart:true, egg_free:true };

function ofValHtml(v, swatch){
  return `<div class="of-val"><span class="of-val-main">${swatch ? `<input type="color" data-o="hex" value="${esc(v.hex || '#cccccc')}" aria-label="Colour swatch">` : ''}<input data-o="label" maxlength="30" placeholder="${swatch ? 'Colour name, e.g. Red' : 'Value, e.g. Large'}" value="${esc(v.label || '')}"></span><label class="of-avail"><input type="checkbox" data-o="avail"${v.available === false ? '' : ' checked'}> Available</label><label class="of-stock" title="Items in stock. Leave empty for no limit; 0 = sold out.">In stock <input data-o="count" type="number" min="0" max="100000" step="1" placeholder="no limit" value="${v.count == null ? '' : esc(v.count)}"></label><button type="button" class="btn small danger" data-o="rmv" aria-label="Remove">&times;</button></div>`;
}
function ofGroupHtml(g){
  const sw = !!g.swatch;
  return `<div class="of-optg" data-swatch="${sw ? 1 : 0}"><div class="of-optg-h"><input data-o="gname" maxlength="30" placeholder="Option name (e.g. Colour, Size)" value="${esc(g.name || '')}"><button type="button" class="btn small danger" data-o="rmg">Remove option</button></div><div class="of-vals">${(g.values || []).map(v => ofValHtml(v, sw)).join('')}</div><button type="button" class="btn small ghost" data-o="addv">+ Add ${sw ? 'colour' : 'value'}</button></div>`;
}
function ofAddonRow(a){
  const row = document.createElement('div');
  row.className = 'of-addon';
  row.dataset.image = a.image || '';
  row.innerHTML = `
    <img class="of-thumb" alt="" ${a.image ? `src="${esc(a.image)}"` : ''}>
    <div class="of-addon-fields">
      <div class="modal-field"><label>Name</label><input data-f="name" maxlength="60" value="${esc(a.name || '')}"></div>
      <div class="modal-field"><label>Price (₹)</label><input data-f="price" type="number" min="0" step="any" value="${esc(a.price == null ? '' : a.price)}"></div>
      <div class="modal-field"><label>Items in stock <small>(empty = no limit, 0 = sold out)</small></label><input data-f="stock" type="number" min="0" max="100000" step="1" placeholder="no limit" value="${a.stock == null ? '' : esc(a.stock)}"></div>
      <div class="modal-field of-note"><label class="avail of-sw"><input type="checkbox" data-f="note24on"${(a.note || a.desc) ? ' checked' : ''}><span class="sw"></span><span><b>24-hour pre-booking note</b> <small data-f="note24state">${(a.note || a.desc) ? 'On' : 'Off'}</small></span></label>
        <input data-f="note" maxlength="160" placeholder="${esc(AO_NOTE)}" value="${esc(a.note || a.desc || AO_NOTE)}"${(a.note || a.desc) ? '' : ' disabled'}></div>
    </div>
    <div class="of-opts"><div class="of-opts-groups">${(a.options || []).map(ofGroupHtml).join('')}</div>
      <div class="of-opts-add"><button type="button" class="btn small ghost" data-o="addcolour">+ Add colour option</button><button type="button" class="btn small ghost" data-o="addextra">+ Add extra option</button></div></div>
    <div class="of-addon-actions"><input type="file" accept="image/*" data-f="file" aria-label="Add-on photo"><label class="avail of-sw of-av"><input type="checkbox" data-f="avail"${a.available === false ? '' : ' checked'}><span class="sw"></span><span><b>Available</b> <small data-f="availstate">${a.available === false ? 'Off' : 'On'}</small></span></label><button type="button" class="btn small danger" data-f="remove">Remove add-on</button></div>`;
  return row;
}
const OF_TEXT_LABELS = {
  czSecStyleTitle:'Style section — title', czSecStyleHelp:'Style section — help line',
  czSecWeightTitle:'Weight section — title', czSecWeightHelp:'Weight section — help line',
  czSecDateTitle:'Date & time section — title', czSecDateHelp:'Date & time section — help line',
  czSecMessageTitle:'Message on cake — title', czMessagePlaceholder:'Message on cake — placeholder',
  czSecSpecialTitle:'Special requests — title', czSpecialPlaceholder:'Special requests — placeholder',
  czSecContactTitle:'Contact details — title', czLabelName:'Contact — name label', czLabelPhone:'Contact — phone label', czLabelAddress:'Contact — address label',
  czSecAllergyTitle:'Allergen section — title', czSecAllergyHelp:'Allergen section — question', czAllergyPlaceholder:'Allergen — placeholder',
  czSecDeliveryTitle:'Delivery section — title', czDeliveryCollection:'Delivery — takeaway button', czDeliveryHome:'Delivery — home delivery button',
  czSummaryTitle:'Order summary — title', czNextButton:'Customise form — Next button',
  aoAmountLabel:'Add-ons step — amount label', aoSkipButton:'Add-ons step — Skip button', aoGoButton:'Add-ons step — Continue button',
  czShortTitle:'Extra cake form — title', czShortHelp:'Extra cake form — helper line', aoMoreButton:'"Add another cake" button',
  czPrevHeading:'Earlier cakes — preview heading', czMaxMsg:'"Maximum cakes reached" message'
};
function ofWeightRow(w, styles){
  const fixed = w.id === 'small' || w.id === 'mini';
  const allowed = Array.isArray(w.styles) ? w.styles : styles.map(s => s.id);
  return `<div class="of-wrow" data-wid="${esc(w.id)}" data-custom="${w.custom ? 1 : 0}">
    <div class="of-row two">
      <div class="modal-field"><label>${esc(fixed ? 'Fixed-price size' : (w.kg != null ? w.kg + ' kg' : 'Weight'))} — name shown</label><input data-f="wlabel" maxlength="30" value="${esc(w.label)}"></div>
      ${w.custom ? `<div class="modal-field"><label>Weight (kg)</label><input data-f="wkg" type="number" min="0.5" max="100" step="0.5" value="${esc(w.kg == null ? '' : w.kg)}"></div>` : ''}
      <label class="of-show"><input type="checkbox" data-f="wenabled"${w.enabled !== false ? ' checked' : ''}> Show</label>
      ${w.custom ? '<button type="button" class="btn small danger" data-f="wremove">Remove weight</button>' : ''}
    </div>
    <div class="of-wstyles"><span>Styles allowed for this size:</span>${styles.map(s => `<label><input type="checkbox" data-ws="${esc(s.id)}"${allowed.includes(s.id) ? ' checked' : ''}> ${esc(s.label)}</label>`).join('')}</div>
  </div>`;
}
function openOrderFormEditor(){
  const f = STATE.orderForm;
  czEl('ofTitle').value = f.title;
  czEl('ofSubtitle').value = f.subtitle;
  czEl('ofStyleNote').value = f.styleNote || '';
  czEl('ofFreeKm').value = f.delivery.freeKm;
  czEl('ofFreeMin').value = f.delivery.freeMinOrder != null ? f.delivery.freeMinOrder : 400;
  czEl('ofPerKm').value = f.delivery.perKm;
  czEl('ofMaxCakes').value = (f.multi || {}).maxCakes || 2;
  czEl('ofMaxQty').value = (f.multi || {}).maxQty || 10;
  czEl('ofQtyOn').checked = (f.multi || {}).qtyEnabled !== false; czEl('ofQtyOnState').textContent = czEl('ofQtyOn').checked ? 'On' : 'Off';
  czEl('ofStyles').innerHTML = f.styles.map(st => `
    <div class="of-row">
      <div class="modal-field"><label>Style name</label><input data-style="${esc(st.id)}" data-f="label" maxlength="60" value="${esc(st.label)}"></div>
      <div class="modal-field"><label>${st.id === 'egg_free' ? 'Flat charge (₹) for cakes with no egg-free price' : 'Extra charge per kg (₹)'}</label>${OF_STYLE_HAS_PRICE[st.id]
        ? `<input data-style="${esc(st.id)}" data-f="perKg" type="number" min="0" step="any" value="${esc(st.perKg || 0)}">`
        : `<input disabled value="Set per cake in Edit cake">`}</div>
      <label class="of-show"><input type="checkbox" data-style="${esc(st.id)}" data-f="enabled"${st.enabled !== false ? ' checked' : ''}> Show</label>
    </div>`).join('');
  czEl('ofWeights').innerHTML = f.weights.map(w => ofWeightRow(w, f.styles)).join('');
  renderGroupRows(czEl('ofGroups'), f.groups);
  czEl('ofTexts').innerHTML = Object.keys(f.texts).map(k => `
    <div class="modal-field"><label>${esc(OF_TEXT_LABELS[k] || k)}</label><input data-text="${esc(k)}" maxlength="200" value="${esc(f.texts[k])}"></div>`).join('');
  czEl('orderFormError').classList.remove('show');
  openModal(orderFormModal);
}
const noteOf = row => row.querySelector('[data-f="note24on"]').checked ? (row.querySelector('[data-f="note"]').value.trim() || AO_NOTE) : '';   // switch off = no note
const addonsEditModal = document.getElementById('addonsEditModal'), addonsEditForm = document.getElementById('addonsEditForm');
function openAddonsEditor(){
  const f = STATE.orderForm;
  czEl('ofAoTitle').value = f.addonsTitle;
  czEl('ofAoSub').value = f.addonsSubtitle;
  czEl('ofAoNote').value = f.addonsNote || '';
  const list = czEl('ofAddons');
  list.innerHTML = '';
  STATE.addons.forEach(a => list.appendChild(ofAddonRow(a)));
  czEl('addonsEditError').classList.remove('show');
  openModal(addonsEditModal);
}
czEl('addonsEditBtn').addEventListener('click', openAddonsEditor);
czEl('addonsEditCancel').addEventListener('click', () => closeModal(addonsEditModal));
addonsEditForm.addEventListener('submit', async e => {
  e.preventDefault();
  const val = id => czEl(id).value.trim();
  const addons = [...czEl('ofAddons').querySelectorAll('.of-addon')].map(row => ({
    name: row.querySelector('[data-f="name"]').value.trim(),
    desc: noteOf(row),
    note: noteOf(row),
    options: [...row.querySelectorAll('.of-optg')].map(g => ({
      name: g.querySelector('[data-o="gname"]').value.trim(), swatch: g.dataset.swatch === '1',
      values: [...g.querySelectorAll('.of-val')].map(v => ({ label: v.querySelector('[data-o="label"]').value.trim(), hex: (v.querySelector('[data-o="hex"]') || {}).value || '', available: v.querySelector('[data-o="avail"]').checked, count: v.querySelector('[data-o="count"]').value.trim() }))
    })).filter(g => g.name || g.values.some(v => v.label)),
    stock: row.querySelector('[data-f="stock"]').value.trim(),
    available: row.querySelector('[data-f="avail"]').checked,
    price: row.querySelector('[data-f="price"]').value === '' ? 0 : Number(row.querySelector('[data-f="price"]').value),
    image: row.dataset.image || ''
  }));
  const btn = addonsEditForm.querySelector('button[type="submit"]');
  await withBusy(btn, 'Saving…', async () => {
    try{
      const res = await adminFetch('/order-form', { method:'PATCH', body: JSON.stringify({ form: { addonsTitle: val('ofAoTitle'), addonsSubtitle: val('ofAoSub'), addonsNote: val('ofAoNote') }, addons }) });
      applyMenu(res.menu); closeModal(addonsEditModal); toast('Saved — visible on every device.');
    }catch(err){
      const box = czEl('addonsEditError'); box.textContent = (err && err.message) || 'Could not save. Please try again.'; box.classList.add('show');
    }
  });
});
czEl('orderFormBtn').addEventListener('click', openOrderFormEditor);
czEl('orderFormCancel').addEventListener('click', () => closeModal(orderFormModal));
wireGroupRows(czEl('ofGroups'), czEl('ofAddGroup'));
czEl('ofAddWeight').addEventListener('click', () => {
  const w = { id: 'w' + Date.now().toString(36), label: '', kg: '', custom: true, enabled: true };
  czEl('ofWeights').insertAdjacentHTML('beforeend', ofWeightRow(w, STATE.orderForm.styles));
});
czEl('ofWeights').addEventListener('click', e => { const b = e.target.closest('[data-f="wremove"]'); if (b) b.closest('.of-wrow').remove(); });
czEl('ofAddAddon').addEventListener('click', () => czEl('ofAddons').appendChild(ofAddonRow({ name:'', price:0, image:'', options:[] })));
czEl('ofAddons').addEventListener('change', e => {
  const av = e.target.closest('[data-f="avail"]');
  if (av){ av.closest('.of-addon').querySelector('[data-f="availstate"]').textContent = av.checked ? 'On' : 'Off'; return; }
  const sw = e.target.closest('[data-f="note24on"]'); if (!sw) return;
  const row = sw.closest('.of-addon'), t = row.querySelector('[data-f="note"]');
  t.disabled = !sw.checked; if (sw.checked && !t.value.trim()) t.value = AO_NOTE;
  row.querySelector('[data-f="note24state"]').textContent = sw.checked ? 'On' : 'Off';
});
czEl('ofAddons').addEventListener('click', e => {
  const b = e.target.closest('[data-o]'); if (!b) return;
  const act = b.dataset.o, row = b.closest('.of-addon');
  if (act === 'addcolour') row.querySelector('.of-opts-groups').insertAdjacentHTML('beforeend', ofGroupHtml({ name:'Colour', swatch:true, values:[{ label:'', hex:'#cccccc', available:true }] }));
  else if (act === 'addextra') row.querySelector('.of-opts-groups').insertAdjacentHTML('beforeend', ofGroupHtml({ name:'', swatch:false, values:[{ label:'', available:true }] }));
  else if (act === 'addv'){ const g = b.closest('.of-optg'); g.querySelector('.of-vals').insertAdjacentHTML('beforeend', ofValHtml({ label:'', hex:'#cccccc', available:true }, g.dataset.swatch === '1')); }
  else if (act === 'rmv') b.closest('.of-val').remove();
  else if (act === 'rmg') b.closest('.of-optg').remove();
});
czEl('ofAddons').addEventListener('click', e => {
  const rm = e.target.closest('[data-f="remove"]');
  if (rm) rm.closest('.of-addon').remove();
});
czEl('ofAddons').addEventListener('change', async e => {
  const input = e.target.closest('[data-f="file"]');
  if (!input || !input.files[0]) return;
  const row = input.closest('.of-addon');
  try{
    const dataUrl = await fileToDataUrl(input.files[0]);
    row.dataset.image = dataUrl;
    row.querySelector('.of-thumb').src = dataUrl;
  }catch(err){ toast('That photo could not be read. Try a JPG or PNG.', 'error'); input.value = ''; }
});
orderFormForm.addEventListener('submit', async e => {
  e.preventDefault();
  const val = id => czEl(id).value.trim();
  const form = {
    title: val('ofTitle'), subtitle: val('ofSubtitle'), styleNote: val('ofStyleNote'),
    styles: STATE.orderForm.styles.map(st => {
      const out = { id: st.id, label: orderFormForm.querySelector(`[data-style="${st.id}"][data-f="label"]`).value.trim(),
                    enabled: orderFormForm.querySelector(`[data-style="${st.id}"][data-f="enabled"]`).checked };
      const price = orderFormForm.querySelector(`[data-style="${st.id}"][data-f="perKg"]`);
      if (price) out.perKg = price.value === '' ? 0 : Number(price.value);
      return out;
    }),
    weights: [...orderFormForm.querySelectorAll('#ofWeights .of-wrow')].map(r => {
      const out = { id: r.dataset.wid, label: r.querySelector('[data-f="wlabel"]').value.trim(), enabled: r.querySelector('[data-f="wenabled"]').checked,
        styles: [...r.querySelectorAll('[data-ws]')].filter(i => i.checked).map(i => i.dataset.ws) };
      if (r.dataset.custom === '1'){ out.custom = true; out.kg = Number(r.querySelector('[data-f="wkg"]').value); }
      return out;
    }),
    groups: collectGroups(czEl('ofGroups')),
    texts: Object.fromEntries([...orderFormForm.querySelectorAll('[data-text]')].map(i => [i.dataset.text, i.value.trim()])),
    multi: { maxCakes: Number(val('ofMaxCakes') || 2), maxQty: Number(val('ofMaxQty') || 10), qtyEnabled: czEl('ofQtyOn').checked },
    delivery: { freeKm: Number(val('ofFreeKm')), perKm: Number(val('ofPerKm')), freeMinOrder: Number(val('ofFreeMin') || 0) }
  };
  const btn = orderFormForm.querySelector('button[type="submit"]');
  await withBusy(btn, 'Saving…', async () => {
    try{
      const res = await adminFetch('/order-form', { method:'PATCH', body: JSON.stringify({ form }) });
      applyMenu(res.menu);
      closeModal(orderFormModal);
      toast('Saved — visible on every device.');
    }catch(err){
      const box = czEl('orderFormError');
      box.textContent = (err && err.message) || 'Could not save. Please try again.';
      box.classList.add('show');
    }
  });
});

/* ---------- staff: cake availability page (cake photo + name + switch) ---------- */
const availModal = document.getElementById('availModal');
let availCat = '';
function availRowHtml(p, cat){
  const st = p.stock == null ? '' : p.stock;
  return `<div class="av-row${p.available === false || p.stock === 0 ? ' off' : ''}">
    <div class="av-thumb">${photoSlot(p.img || cat.image, assignTone(cat.id, p.n), '', false, '')}</div>
    <div class="av-name">${esc(p.n)}${p.stock === 0 ? '<span class="st-tag">Sold out</span>' : ''}</div>
    <div class="av-ctrls">
      <label class="avail"><input type="checkbox" data-av="${esc(p.id)}"${p.available === false ? '' : ' checked'}><span class="sw"></span><span>${p.available === false ? 'Unavailable' : 'Available'}</span></label>
      <label class="st-num">Cakes left<input type="number" min="0" max="100000" step="1" inputmode="numeric" placeholder="no limit" data-stock="${esc(p.id)}" value="${esc(st)}"></label>
    </div>
  </div>`;
}
function renderAvail(){
  const q = (czEl('availSearch').value || '').trim().toLowerCase();
  const tops = STATE.categories.filter(c => !c.parent);
  if (!tops.some(c => c.id === availCat)) availCat = tops.length ? tops[0].id : '';
  const count = top => { const cats = subCats(top.id).length ? subCats(top.id) : [top]; const all = cats.flatMap(c => STATE.products[c.id] || []); return `${all.filter(p => p.available !== false).length}/${all.length}`; };
  const g = STATE.orderForm.multi || {}, gOn = g.qtyEnabled !== false;
  czEl('availGeneral').checked = gOn;
  czEl('availGeneralTxt').innerHTML = `<b>Quantity for all cakes: ${gOn ? 'On' : 'Off'}</b> <small>${gOn ? 'Customers can choose how many of a cake.' : 'Customers order one of each cake.'}</small>`;
  czEl('availTabs').innerHTML = tops.map(c => `<button type="button" class="tab${!q && c.id === availCat ? ' active' : ''}" data-avcat="${esc(c.id)}">${esc(c.name)} <small>${count(c)}</small></button>`).join('');
  const list = czEl('availList'), keep = list.scrollTop, groups = [];
  (q ? tops : tops.filter(c => c.id === availCat)).forEach(top => {
    const subs = subCats(top.id);
    (subs.length ? subs : [top]).forEach(cat => {
      const items = (STATE.products[cat.id] || []).filter(p => !q || p.n.toLowerCase().includes(q));
      if (items.length) groups.push({ title: subs.length ? `${top.name} › ${cat.name}` : (q ? top.name : ''), cat, items });
    });
  });
  list.innerHTML = groups.map(g => `<div class="av-group">${g.title ? `<h4>${esc(g.title)} <small>${g.items.filter(p => p.available !== false).length} of ${g.items.length} available</small></h4>` : ''}<div class="av-grid">${g.items.map(p => availRowHtml(p, g.cat)).join('')}</div></div>`).join('') || '<p class="empty-note">No cakes found.</p>';
  list.scrollTop = keep;
}
czEl('availTabs').addEventListener('click', e => { const t = e.target.closest('[data-avcat]'); if (!t) return; availCat = t.dataset.avcat; czEl('availSearch').value = ''; czEl('availList').scrollTop = 0; renderAvail(); });
czEl('availBtn').addEventListener('click', () => { czEl('availSearch').value = ''; renderAvail(); openModal(availModal); czEl('availList').scrollTop = 0; });
czEl('availClose').addEventListener('click', () => closeModal(availModal));
czEl('availSearch').addEventListener('input', renderAvail);
czEl('availList').addEventListener('change', async e => {
  const av = e.target.closest('[data-av]'), num = e.target.closest('[data-stock]');
  if (!av && !num) return;
  const id = (av || num).dataset.av || (av || num).dataset.stock;
  const body = av ? { available: av.checked } : { stock: num.value.trim() === '' ? null : num.value.trim() };
  try{
    const res = await adminFetch(`/products/${id}`, { method:'PATCH', body: JSON.stringify(body) });
    applyMenu(res.menu); renderAvail();
    toast(av ? (av.checked ? 'Cake is available' : 'Cake marked unavailable') : (body.stock === null ? 'No stock limit for this cake' : 'Stock saved'));
  }catch(err){ saveFailed(err); renderAvail(); }
});
czEl('availGeneral').addEventListener('change', async e => {
  const on = e.target.checked;
  try{
    const res = await adminFetch('/order-form', { method:'PATCH', body: JSON.stringify({ form: { multi: { ...(STATE.orderForm.multi || {}), qtyEnabled: on } } }) });
    applyMenu(res.menu); renderAvail(); toast(on ? 'Quantity is on for all cakes' : 'Quantity is off for all cakes');
  }catch(err){ saveFailed(err); renderAvail(); }
});

/* ---------- basket panel: the cakes already in this order, with edit / remove ---------- */
const cartModal = czEl('cartModal');
function cartPanelRender(){
  const items = cartLoad();
  if (!items.length){ closeModal(cartModal); return; }
  const f = items[0].data.form || {}, d = items[0].data.delivery;
  czEl('cartWho').textContent = [f.name, f.phone, d === 'home' ? 'Home delivery' : 'Takeaway / Collection', [czDateLabel(f.date), f.time].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  czEl('cartList').innerHTML = items.map((it, i) => {
    const d2 = it.data, src = d2.item.img || (d2.cat && d2.cat.image) || '';
    return `<div class="cart-row"><button type="button" class="cz-prev-card" data-cedit="${i}">${src ? `<img src="${esc(src)}" alt="">` : ''}<div><b>${esc(cartLabel(it))}</b><span>${esc([d2.weightLabel, ...(d2.styleLabels || [])].filter(Boolean).join(' · '))} · ${esc(currency(it.total))}</span><br><em>Tap to edit</em></div></button><button type="button" class="cart-rm" data-crm="${i}">Remove</button></div>`;
  }).join('');
  czEl('cartTotal').textContent = currency(cartSum(items));
}
czEl('cartBarOpen').addEventListener('click', () => { cartPanelRender(); openModal(cartModal); });
czEl('cartClose').addEventListener('click', () => closeModal(cartModal));
czEl('cartSendBtn').addEventListener('click', () => { closeModal(cartModal); cartSendAll(); });
cartModal.addEventListener('click', e => {
  if (e.target === cartModal) return closeModal(cartModal);
  const ed = e.target.closest('[data-cedit]'), rm = e.target.closest('[data-crm]');
  if (ed){ closeModal(cartModal); openCustomise(null, null, null, { editIndex: Number(ed.dataset.cedit) }); }
  else if (rm){
    if (!confirm('Remove this cake from your order?')) return;
    const items = cartLoad(); items.splice(Number(rm.dataset.crm), 1); cartSave(items); cartPanelRender();
    toast('Cake removed from your order.');
  }
});

/* ============================================================
   STAFF: cake stock (cakes left + quantity on/off), and the orders customers sent
   ============================================================ */
czEl('ofQtyOn').addEventListener('change', e => { czEl('ofQtyOnState').textContent = e.target.checked ? 'On' : 'Off'; });

const cakeOrdersModal = czEl('cakeOrdersModal');
async function loadCakeOrders(){
  const box = czEl('cakeOrdersList');
  try{
    const orders = await adminFetch('/cake-orders');
    renderCakeOrders(orders);
  }catch(err){ box.innerHTML = `<p class="empty-note">${esc(err.message || 'Could not load the orders.')}</p>`; }
}
function renderCakeOrders(orders){
  const box = czEl('cakeOrdersList');
  const label = { pending:'Waiting for you', confirmed:'Confirmed', cancelled:'Cancelled (cakes returned)' };
  box.innerHTML = orders.map(o => `<div class="co-card" data-oid="${o.id}">
    <div class="co-top"><b>${esc(o.name || 'No name')} ${o.phone ? '· ' + esc(o.phone) : ''}</b><span class="co-chip ${esc(o.status)}">${esc(label[o.status] || o.status)}</span></div>
    <small>${esc(new Date(o.sentAt).toLocaleString())} · ${esc(currency(o.total))}</small>
    <div class="co-items">${o.items.map(i => `${esc(i.name)} × ${esc(i.qty)}`).join(', ')}</div>
    ${o.status === 'cancelled' ? '' : `<div class="co-actions">${o.status === 'pending' ? '<button type="button" class="btn small gold" data-costatus="confirmed">Confirm order</button>' : ''}<button type="button" class="btn small danger" data-costatus="cancelled">Cancel and return cakes to stock</button></div>`}
    <details><summary>Show the message</summary><pre>${esc(o.summary || '')}</pre></details>
  </div>`).join('') || '<p class="empty-note">No orders have been sent yet.</p>';
}
czEl('cakeOrdersBtn').addEventListener('click', () => { openModal(cakeOrdersModal); czEl('cakeOrdersList').innerHTML = '<p class="empty-note">Loading…</p>'; loadCakeOrders(); });
czEl('cakeOrdersClose').addEventListener('click', () => closeModal(cakeOrdersModal));
czEl('cakeOrdersList').addEventListener('click', async e => {
  const b = e.target.closest('[data-costatus]'); if (!b) return;
  const id = b.closest('[data-oid]').dataset.oid, status = b.dataset.costatus;
  if (status === 'cancelled' && !confirm('Cancel this order and put its cakes back in stock?')) return;
  try{
    const res = await adminFetch(`/cake-orders/${id}`, { method:'PATCH', body: JSON.stringify({ status }) });
    applyMenu(res.menu); renderCakeOrders(res.orders); toast(status === 'confirmed' ? 'Order confirmed' : 'Order cancelled, cakes are back in stock');
  }catch(err){ saveFailed(err); loadCakeOrders(); }
});

/* ============================================================
   BOOT
   ============================================================ */
initState();

// Staying logged in across a page refresh (this tab only; closing the tab logs out).
(async function restoreStaffSession(){
  let saved = null;
  try{ saved = sessionStorage.getItem(ADMIN_SESSION_KEY); }catch(e){}
  const offerLogin = () => { if (isStaffAddress() && !ADMIN_ON) openLoginModal(); };
  if (!saved){ offerLogin(); return; }
  ADMIN_TOKEN = saved;
  try{
    await apiFetch('/staff/me', {headers: authHeaders()});
    enterAdmin();
  }catch(err){
    ADMIN_TOKEN = null;
    if (err.status === 401){ try{ sessionStorage.removeItem(ADMIN_SESSION_KEY); }catch(e){} }
    offerLogin();
  }
})();

} catch (err) {
  console.error("Biscotti app failed to start:", err);
  var s = document.getElementById("splash");
  if (s) s.classList.add("hide");
  document.body.classList.remove("no-scroll");
}
})();
