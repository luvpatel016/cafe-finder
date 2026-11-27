"use strict";

const NYC_BOUNDS = "(40.4774,-74.2591,40.9176,-73.7004)";
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const NYC_OPEN_DATA_URL = "https://data.cityofnewyork.us/resource/43nn-pn8j.json";
const VERIFIED_MENU_URL = "./data/verified-menu-items.json";
const elements = {
  search: document.querySelector("#search"),
  borough: document.querySelector("#borough"),
  vegetarian: document.querySelector("#vegetarian-filter"),
  eggFree: document.querySelector("#egg-free-filter"),
  lactoseFree: document.querySelector("#lactose-free-filter"),
  tradition: document.querySelector("#tradition"),
  title: document.querySelector("#results-title"),
  status: document.querySelector("#status"),
  list: document.querySelector("#cafe-list"),
  note: document.querySelector("#data-note"),
  retry: document.querySelector("#retry"),
};

const FOOD_TRADITIONS = {
  asian: new Set([
    "asian", "chinese", "japanese", "korean", "thai", "vietnamese", "indonesian",
    "malaysian", "filipino", "taiwanese", "lao", "burmese", "cambodian",
    "singaporean", "mongolian",
  ]),
  south_asian: new Set([
    "south_asian", "indian", "pakistani", "bangladeshi", "sri_lankan", "nepali",
    "tibetan",
  ]),
  hispanic_latine: new Set([
    "hispanic", "latin_american", "mexican", "brazilian", "peruvian", "colombian",
    "argentinian", "venezuelan", "cuban", "puerto_rican", "dominican",
    "salvadoran", "guatemalan", "honduran", "nicaraguan", "bolivian", "chilean",
    "ecuadorian", "uruguayan",
  ]),
  african_diaspora: new Set([
    "african", "west_african", "east_african", "ethiopian", "nigerian", "ghanaian",
    "senegalese", "kenyan", "south_african", "soul", "soul_food", "southern",
    "jamaican", "haitian", "trinidadian", "guyanese",
  ]),
};

let cafes = [];
let verifiedMenuCafes = [];
let menuCatalogLoading = true;
let menuCatalogError = null;
let markers = new Map();
let selectedCafeId = null;
let hasLoaded = false;
let cafeDataSource = "";
let map;

function createMap() {
  if (!window.L) {
    showError("The map library did not load. Check your connection and try again.");
    return;
  }

  map = L.map("map", { scrollWheelZoom: false }).setView([40.7306, -73.9866], 11);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}

function hasExplicitYes(value) {
  return ["yes", "only", "available"].includes(String(value || "").trim().toLowerCase());
}

function getDietaryStatus(tags, keys) {
  const values = keys
    .map((key) => String(tags[key] || "").trim().toLowerCase())
    .filter(Boolean);
  const hasYes = values.some((value) => hasExplicitYes(value));
  const hasNo = values.some((value) => ["no", "none"].includes(value));

  if (hasYes === hasNo) return null;
  return hasYes;
}

function classifyFoodTraditions(cuisineValue) {
  const cuisineTags = String(cuisineValue || "")
    .split(";")
    .map((tag) => tag.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));

  return Object.entries(FOOD_TRADITIONS)
    .filter(([, tags]) => cuisineTags.some((tag) => tags.has(tag)))
    .map(([tradition]) => tradition);
}

function toCafe(element) {
  const tags = element.tags || {};
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!tags.name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  return {
    id: `${element.type}-${element.id}`,
    name: tags.name,
    lat,
    lon,
    address: street || tags["addr:suburb"] || tags["addr:neighbourhood"] || "Address not listed",
    borough: tags["addr:borough"] || tags["addr:city"] || tags["addr:suburb"] || "",
    cuisine: (tags.cuisine || "Cafe").replaceAll(";", ", "),
    foodTraditions: classifyFoodTraditions(tags.cuisine),
    vegetarian: getDietaryStatus(tags, ["diet:vegetarian", "diet:vegan"]),
    eggFree: getDietaryStatus(tags, ["diet:egg_free", "diet:egg-free", "diet:eggfree"]),
    lactoseFree: getDietaryStatus(tags, [
      "diet:lactose_free", "diet:lactose-free", "diet:lactosefree",
    ]),
    openingHours: tags.opening_hours || "",
    website: tags.website || tags["contact:website"] || "",
    wifi: ["yes", "free", "customers"].includes(tags.internet_access || ""),
    outdoorSeating: tags.outdoor_seating === "yes",
  };
}

function toNycCafe(row) {
  const lat = Number(row.latitude);
  const lon = Number(row.longitude);
  if (!row.dba || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return {
    id: `nyc-${row.camis}`,
    name: row.dba,
    lat,
    lon,
    address: [row.building, row.street, row.boro].filter(Boolean).join(" "),
    borough: row.boro || "",
    cuisine: "Coffee/Tea",
    foodTraditions: [],
    vegetarian: null,
    eggFree: null,
    lactoseFree: null,
    openingHours: "",
    website: "",
    wifi: false,
    outdoorSeating: false,
  };
}

function safeWebsite(value) {
  try {
    const url = new URL(value.startsWith("http") ? value : `https://${value}`);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function makeTag(text, iconText) {
  const tag = document.createElement("span");
  if (iconText) {
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = iconText;
    tag.append(icon, document.createTextNode(` ${text}`));
  } else {
    tag.textContent = text;
  }
  return tag;
}

function makeDirections(cafe, location) {
  const section = document.createElement("div");
  section.className = `${location}-directions`;

  const heading = document.createElement("span");
  heading.className = "directions-label";
  heading.textContent = "Get directions";

  const links = document.createElement("div");
  links.className = "direction-links";

  const appleMaps = new URL("https://maps.apple.com/");
  appleMaps.searchParams.set("daddr", `${cafe.lat},${cafe.lon}`);
  appleMaps.searchParams.set("q", cafe.name);

  const googleMaps = new URL("https://www.google.com/maps/dir/");
  googleMaps.searchParams.set("api", "1");
  googleMaps.searchParams.set("destination", `${cafe.lat},${cafe.lon}`);

  for (const [label, url] of [["Apple Maps", appleMaps], ["Google Maps", googleMaps]]) {
    const link = document.createElement("a");
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `${label} directions to ${cafe.name}`);
    link.textContent = label;
    links.append(link);
  }

  section.append(heading, links);
  return section;
}

function makeCafeCard(cafe, index) {
  const article = document.createElement("article");
  article.className = `cafe-card${cafe.id === selectedCafeId ? " cafe-card-selected" : ""}`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "cafe-card-main";
  button.setAttribute("aria-pressed", String(cafe.id === selectedCafeId));
  button.addEventListener("click", () => selectCafe(cafe.id, true));

  const topLine = document.createElement("div");
  topLine.className = "card-topline";
  const number = document.createElement("span");
  number.className = "card-index";
  number.textContent = String(index + 1).padStart(2, "0");
  const cuisine = document.createElement("span");
  cuisine.className = "card-cuisine";
  cuisine.textContent = cafe.cuisine;
  const arrow = document.createElement("span");
  arrow.className = "card-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "↗";
  topLine.append(number, cuisine, arrow);

  const title = document.createElement("h3");
  title.textContent = cafe.name;
  const address = document.createElement("p");
  address.className = "card-address";
  const pin = document.createElement("span");
  pin.setAttribute("aria-hidden", "true");
  pin.textContent = "⌖";
  address.append(pin, document.createTextNode(` ${cafe.address}`));

  const tags = document.createElement("div");
  tags.className = "card-tags";
  if (cafe.wifi) tags.append(makeTag("Wi-Fi", "⌁"));
  if (cafe.outdoorSeating) tags.append(makeTag("Outdoor seating"));
  if (cafe.vegetarian === true) tags.append(makeTag("Vegetarian options"));
  if (cafe.eggFree === true) tags.append(makeTag("Egg-free options"));
  if (cafe.lactoseFree === true) tags.append(makeTag("Lactose-free options"));
  for (const tradition of cafe.foodTraditions) {
    tags.append(makeTag(FOOD_TRADITION_LABELS[tradition]));
  }
  if (cafe.openingHours) tags.append(makeTag(cafe.openingHours));

  button.append(topLine, title, address, tags);
  const footer = document.createElement("div");
  footer.className = "card-footer";
  footer.append(makeDirections(cafe, "card"));

  const website = safeWebsite(cafe.website);
  if (website) {
    const link = document.createElement("a");
    link.className = "card-website";
    link.href = website;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Visit website ↗";
    footer.append(link);
  }
  article.append(button, footer);
  return article;
}

function makeMenuItemCard(entry, index) {
  const { cafe, item } = entry;
  const article = document.createElement("article");
  article.className = "menu-item-card";

  const topLine = document.createElement("div");
  topLine.className = "menu-item-topline";
  const number = document.createElement("span");
  number.className = "card-index";
  number.textContent = String(index + 1).padStart(2, "0");
  const neighborhood = document.createElement("span");
  neighborhood.className = "card-cuisine";
  neighborhood.textContent = cafe.neighborhood;
  topLine.append(number, neighborhood);

  const name = document.createElement("h3");
  name.textContent = item.name;
  const cafeName = document.createElement("p");
  cafeName.className = "menu-item-cafe";
  cafeName.textContent = `${cafe.name} · ${cafe.address}`;
  article.append(topLine, name, cafeName);

  if (item.description) {
    const description = document.createElement("p");
    description.className = "menu-item-description";
    description.textContent = item.description;
    article.append(description);
  }

  const tags = document.createElement("div");
  tags.className = "card-tags";
  for (const tag of item.dietaryTags) {
    tags.append(makeTag(DIETARY_LABELS[tag]));
  }
  article.append(tags);

  const footer = document.createElement("div");
  footer.className = "card-footer";
  footer.append(makeDirections(cafe, "card"));
  const menuUrl = safeWebsite(item.sourceUrl || cafe.menuUrl);
  if (menuUrl) {
    const sourceLink = document.createElement("a");
    sourceLink.className = "card-website";
    sourceLink.href = menuUrl;
    sourceLink.target = "_blank";
    sourceLink.rel = "noopener noreferrer";
    sourceLink.textContent = `Menu source · checked ${cafe.lastVerified}`;
    footer.append(sourceLink);
  }
  article.append(footer);
  return article;
}

const FOOD_TRADITION_LABELS = {
  asian: "Asian",
  south_asian: "South Asian",
  hispanic_latine: "Hispanic / Latine",
  african_diaspora: "African & diaspora",
};

const DIETARY_LABELS = {
  vegetarian: "Vegetarian",
  egg_free: "Egg-free",
  lactose_free: "Lactose-free",
};

function hasDietaryPreferences() {
  return elements.vegetarian.checked || elements.eggFree.checked || elements.lactoseFree.checked;
}

function getFilteredMenuItems() {
  const query = elements.search.value.trim().toLocaleLowerCase();
  const borough = elements.borough.value;
  const tradition = elements.tradition.value;
  const preferences = [
    elements.vegetarian.checked && "vegetarian",
    elements.eggFree.checked && "egg_free",
    elements.lactoseFree.checked && "lactose_free",
  ].filter(Boolean);

  return verifiedMenuCafes.flatMap((cafe) => {
    const cafeSearch = `${cafe.name} ${cafe.address} ${cafe.neighborhood}`.toLocaleLowerCase();
    const matchesCafe = (!borough || `${cafe.borough} ${cafe.address} ${cafe.neighborhood}`.toLocaleLowerCase().includes(borough)) &&
      (!tradition || cafe.foodTraditions.includes(tradition));
    if (!matchesCafe) return [];

    return cafe.items
      .filter((item) => {
        const itemSearch = `${item.name} ${item.description || ""}`.toLocaleLowerCase();
        return preferences.every((preference) => item.dietaryTags.includes(preference)) &&
          (!query || itemSearch.includes(query) || cafeSearch.includes(query));
      })
      .map((item) => ({ cafe, item }));
  });
}

async function loadVerifiedMenuCatalog() {
  try {
    const response = await fetch(VERIFIED_MENU_URL);
    if (!response.ok) throw new Error(`Menu catalog returned HTTP ${response.status}.`);
    const data = await response.json();
    if (!Array.isArray(data.cafes)) {
      throw new Error("Menu catalog does not contain a cafes list.");
    }

    verifiedMenuCafes = data.cafes.map((cafe) => ({
      ...cafe,
      borough: cafe.borough || "Manhattan",
      foodTraditions: classifyFoodTraditions((cafe.cuisineTags || []).join(";")),
      items: (Array.isArray(cafe.items) ? cafe.items : []).filter((item) =>
        typeof item.name === "string" &&
        Array.isArray(item.dietaryTags) &&
        item.dietaryTags.length > 0 &&
        item.dietaryTags.every((tag) => Object.hasOwn(DIETARY_LABELS, tag)),
      ),
    }));
    menuCatalogError = null;
  } catch (error) {
    console.error("Could not load the verified menu catalog.", error);
    menuCatalogError = "Verified menu details couldn't be loaded. Please try again.";
  } finally {
    menuCatalogLoading = false;
    render();
  }
}

function createPopup(cafe) {
  const popup = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = cafe.name;
  const address = document.createElement("div");
  address.textContent = cafe.address;
  popup.append(title, address, makeDirections(cafe, "popup"));
  return popup;
}

function updateMap(list) {
  if (!map) return;
  markers.forEach((marker) => marker.remove());
  markers.clear();

  for (const cafe of list) {
    const marker = L.circleMarker([cafe.lat, cafe.lon], {
      radius: cafe.id === selectedCafeId ? 9 : 6,
      color: "#fffaf2",
      weight: 3,
      fillColor: cafe.id === selectedCafeId ? "#b95837" : "#df855c",
      fillOpacity: 1,
    }).addTo(map);
    marker.bindPopup(createPopup(cafe));
    marker.on("click", () => selectCafe(cafe.id, true));
    markers.set(cafe.id, marker);
  }
}

function selectCafe(id, moveMap) {
  selectedCafeId = id;
  render();
  const cafe = cafes.find((item) => item.id === id);
  if (moveMap && cafe) {
    map.flyTo([cafe.lat, cafe.lon], Math.max(map.getZoom(), 15), { duration: 0.6 });
    markers.get(id)?.openPopup();
  }
}

function getFilteredCafes() {
  const query = elements.search.value.trim().toLocaleLowerCase();
  const borough = elements.borough.value;
  return cafes.filter((cafe) => {
    const searchable = `${cafe.name} ${cafe.address} ${cafe.borough} ${cafe.cuisine}`.toLocaleLowerCase();
    return (!query || searchable.includes(query)) &&
      (!borough || `${cafe.borough} ${cafe.address}`.toLocaleLowerCase().includes(borough)) &&
      (!elements.vegetarian.checked || cafe.vegetarian === true) &&
      (!elements.eggFree.checked || cafe.eggFree === true) &&
      (!elements.lactoseFree.checked || cafe.lactoseFree === true) &&
      (!elements.tradition.value || cafe.foodTraditions.includes(elements.tradition.value));
  });
}

function showMenuItems() {
  if (menuCatalogLoading) {
    elements.title.textContent = "Loading verified menu items…";
    elements.status.hidden = false;
    elements.status.textContent = "Loading verified menu items…";
    elements.list.replaceChildren();
    elements.note.hidden = true;
    return;
  }
  if (menuCatalogError) {
    elements.title.textContent = "Menu details unavailable";
    elements.status.hidden = false;
    elements.status.textContent = menuCatalogError;
    elements.list.replaceChildren();
    elements.note.hidden = true;
    return;
  }

  const items = getFilteredMenuItems();
  elements.title.textContent = `${items.length} verified menu ${items.length === 1 ? "item" : "items"}`;
  elements.status.hidden = items.length > 0;
  elements.status.textContent = "No verified menu items match. Items without a clear source-backed dietary label are left out.";
  elements.list.replaceChildren(...items.map(makeMenuItemCard));
  elements.note.hidden = false;
  elements.note.textContent = "Menu labels reflect the linked source and may change. Always confirm ingredients and allergy needs with the cafe.";
  const visibleCafes = [...new Map(items.map(({ cafe }) => [cafe.name, cafe])).values()];
  updateMap(visibleCafes);
}

function render() {
  if (!hasLoaded) return;
  if (hasDietaryPreferences()) {
    showMenuItems();
    return;
  }

  const filtered = getFilteredCafes();
  const hasFoodFilters = elements.vegetarian.checked || elements.eggFree.checked ||
    elements.lactoseFree.checked || elements.tradition.value;
  elements.title.textContent = `${filtered.length} ${filtered.length === 1 ? "place" : "places"} to pause`;
  elements.status.hidden = filtered.length > 0;
  elements.status.textContent = cafes.length
    ? hasFoodFilters
      ? "No listings match those food filters. Only explicit source tags count; unknown details are not included."
      : "No cafes match that search. Try another name or borough."
    : "No named cafes were found. Try again later.";
  elements.list.replaceChildren(...filtered.map(makeCafeCard));
  elements.note.hidden = !hasLoaded;
  elements.note.textContent = cafeDataSource === "OpenStreetMap"
    ? "Food filters use only explicit OpenStreetMap tags; menu details may be incomplete."
    : "NYC coffee/tea listings have no menu tags; food filters only match explicit OpenStreetMap details.";
  updateMap(filtered);
}

function showError(message) {
  elements.status.replaceChildren(document.createTextNode(message));
  elements.status.hidden = false;
  elements.status.classList.add("error-message");
  elements.retry.hidden = false;
  elements.title.textContent = "Cafe listings unavailable";
  elements.note.hidden = true;
}

async function loadCafes() {
  elements.retry.hidden = true;
  elements.status.hidden = false;
  elements.status.classList.remove("error-message");
  elements.status.replaceChildren(
    Object.assign(document.createElement("span"), { className: "spinner", "aria-hidden": "true" }),
    document.createTextNode("Finding cafes around the five boroughs…"),
  );
  elements.title.textContent = "Finding your cafes…";
  elements.list.replaceChildren();

  const query = `[out:json][timeout:25];(node["amenity"="cafe"]["name"]${NYC_BOUNDS};way["amenity"="cafe"]["name"]${NYC_BOUNDS};relation["amenity"="cafe"]["name"]${NYC_BOUNDS};);out center tags;`;

  try {
    const overpassController = new AbortController();
    const overpassTimeout = setTimeout(() => overpassController.abort(), 6000);
    try {
      const response = await fetch(OVERPASS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({ data: query }),
        signal: overpassController.signal,
      });
      if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}.`);
      const data = await response.json();
      const openStreetMapCafes = (data.elements || [])
        .map(toCafe)
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name));
      if (openStreetMapCafes.length === 0) {
        throw new Error("Overpass returned no named cafes.");
      }
      cafes = openStreetMapCafes;
      cafeDataSource = "OpenStreetMap";
    } catch (overpassError) {
      console.warn("Overpass is unavailable; trying NYC Open Data.", overpassError);
      elements.status.replaceChildren(
        Object.assign(document.createElement("span"), { className: "spinner", "aria-hidden": "true" }),
        document.createTextNode("Switching to NYC Health Department listings…"),
      );
      const params = new URLSearchParams({
        $select: "camis,dba,boro,building,street,cuisine_description,latitude,longitude",
        $where: "cuisine_description = 'Coffee/Tea' AND latitude IS NOT NULL AND longitude IS NOT NULL",
        $group: "camis,dba,boro,building,street,cuisine_description,latitude,longitude",
        $order: "dba",
        $limit: "5000",
      });
      const response = await fetch(`${NYC_OPEN_DATA_URL}?${params}`);
      if (!response.ok) throw new Error(`NYC Open Data returned HTTP ${response.status}.`);
      const rows = await response.json();
      cafes = rows.map(toNycCafe).filter(Boolean);
      cafeDataSource = "NYC Open Data";
    } finally {
      clearTimeout(overpassTimeout);
    }

    hasLoaded = true;
    elements.status.hidden = true;
    elements.retry.hidden = true;
    render();
  } catch (error) {
    console.error("Could not load cafes from OpenStreetMap or NYC Open Data.", error);
    showError("Cafe listings are temporarily unavailable. Check your connection and try again.");
  }
}

createMap();
elements.search.addEventListener("input", render);
elements.borough.addEventListener("change", render);
elements.vegetarian.addEventListener("change", render);
elements.eggFree.addEventListener("change", render);
elements.lactoseFree.addEventListener("change", render);
elements.tradition.addEventListener("change", render);
elements.retry.addEventListener("click", loadCafes);
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    elements.search.focus();
  }
});
loadVerifiedMenuCatalog();
loadCafes();
