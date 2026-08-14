/* ==========================================================
   FindIt — front-end prototype logic
   The application state is sourced from the Django REST API.
   ========================================================== */

const CATEGORIES = ["Electronics", "Bags", "ID Cards", "Keys", "Books", "Clothing", "Jewelry", "Water Bottles", "Documents", "Other"];

/* ----------------------------------------------------------
   In-memory app state, now sourced from the Django API
   (see api.js) instead of localStorage. `state.items` /
   `state.claims` are just the last page of results fetched
   for whichever view is currently on screen — each render
   function re-fetches what it needs.
   ---------------------------------------------------------- */
let state = {
  currentUser: null,   // { id, email, name, role } from Api.me() / login() / register()
  items: [],            // items backing the view currently on screen
  claims: [],            // claims backing "My claims" or the admin queue
};

// Normalizes the API's item shape (snake_case `held_at`) to the
// `heldAt` key the rest of this file already expects.
const API_ORIGIN = new URL(API_BASE, window.location.href).origin;
function normalizeItem(item){
  if(!item) return item;
  const image = item.image && item.image.startsWith("http") ? item.image : (item.image ? API_ORIGIN + item.image : null);
  return { ...item, heldAt: item.held_at, image };
}
function normalizeItems(items){ return (items || []).map(normalizeItem); }

/* ---------------- toast (stacking, with type icons) ---------------- */
const TOAST_ICONS = {
  info: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M12 8v.01M12 11v5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  success: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M8 12.5l2.5 2.5L16 9.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  error: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M9 9l6 6M15 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`
};
function toast(msg, type){
  type = type || "info";
  const container = document.getElementById("toastContainer");
  const item = document.createElement("div");
  item.className = "toast-item" + (type !== "info" ? " " + type : "");
  item.innerHTML = `<span class="toast-icon">${TOAST_ICONS[type]}</span><span>${escapeHTML(msg)}</span>`;
  container.appendChild(item);
  setTimeout(()=>{
    item.classList.add("leaving");
    setTimeout(()=> item.remove(), 220);
  }, 2800);
}

/* ---------------- back to top ---------------- */
const backToTopBtn = document.getElementById("backToTop");
backToTopBtn.hidden = false; // stays mounted; CSS opacity/transform handle visibility
window.addEventListener("scroll", ()=>{
  backToTopBtn.classList.toggle("visible", window.scrollY > 420);
}, { passive:true });
backToTopBtn.addEventListener("click", ()=> window.scrollTo({top:0, behavior:"smooth"}));

/* ---------------- confetti burst ---------------- */
function confettiBurst(originEl){
  const colors = ["#F2A100","#1E8E5A","#12203A","#D64550"];
  const rect = originEl ? originEl.getBoundingClientRect() : { left: window.innerWidth/2, top: window.innerHeight/2, width:0, height:0 };
  const originX = rect.left + rect.width/2, originY = rect.top + rect.height/2;
  for(let i=0;i<18;i++){
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    const angle = Math.random()*Math.PI*2;
    const dist = 60 + Math.random()*80;
    piece.style.setProperty("--dx", Math.cos(angle)*dist + "px");
    piece.style.setProperty("--dy", Math.sin(angle)*dist + "px");
    piece.style.setProperty("--rot", (Math.random()*360) + "deg");
    piece.style.left = originX + "px";
    piece.style.top = originY + "px";
    piece.style.background = colors[i % colors.length];
    document.body.appendChild(piece);
    setTimeout(()=> piece.remove(), 850);
  }
}

/* ---------------- keyboard shortcuts ---------------- */
document.addEventListener("keydown", (e)=>{
  if(e.key === "/" && !["INPUT","TEXTAREA","SELECT"].includes(document.activeElement.tagName)){
    e.preventDefault();
    const home = !document.getElementById("view-home").hidden;
    if(home) document.getElementById("heroSearchInput").focus();
    else { showView("browse"); document.getElementById("filterKeyword").focus(); }
  }
});

/* ---------------- view routing ---------------- */
function showView(name){
  document.querySelectorAll(".view").forEach(v => v.hidden = true);
  const target = document.getElementById("view-" + name);
  if(target) target.hidden = false;
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  document.getElementById("mainNav").classList.remove("open");
  window.scrollTo({top:0, behavior:"smooth"});

  if(name === "browse") renderBrowse();
  if(name === "my-claims") renderMyClaims();
  if(name === "admin") renderAdmin();
}

document.querySelectorAll("[data-view]").forEach(el=>{
  el.addEventListener("click", (e)=>{
    e.preventDefault();
    showView(el.dataset.view);
  });
});
document.getElementById("navToggle").addEventListener("click", ()=>{
  document.getElementById("mainNav").classList.toggle("open");
});

/* ---------------- category selects ---------------- */
async function populateCategorySelects(){
  const targets = [
    document.getElementById("heroSearchCategory"),
    document.getElementById("filterCategory"),
    ...document.querySelectorAll('.report-form select[name="category"]')
  ];
  let categories = CATEGORIES;
  try { categories = await Api.getCategories(); } catch(e){ /* fall back to the hardcoded list */ }
  targets.forEach(sel=>{
    categories.forEach(cat=>{
      const opt = document.createElement("option");
      opt.value = cat; opt.textContent = cat;
      sel.appendChild(opt);
    });
  });

  const locSel = document.getElementById("filterLocation");
  try{
    const allItems = normalizeItems(await Api.listItems({ include_returned: 1 }));
    const locations = [...new Set(allItems.map(i=>i.location))];
    locations.forEach(loc=>{
      const opt = document.createElement("option");
      opt.value = loc; opt.textContent = loc;
      locSel.appendChild(opt);
    });
  }catch(e){ /* leave "All locations" only */ }
}

/* ---------------- tag card rendering ---------------- */
function placeholderIcon(){
  return `<svg width="30" height="30" viewBox="0 0 24 24" fill="none"><path d="M4 10h13a3 3 0 0 1 0 6H8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="10" r="2" stroke="currentColor" stroke-width="1.6"/></svg>`;
}

function tagCardHTML(item){
  const statusBadge = item.status === "returned"
    ? `<span class="badge badge-returned">Returned</span>`
    : item.status === "claimed"
    ? `<span class="badge badge-claimed">Claimed</span>`
    : `<span class="badge ${item.type === "lost" ? "badge-lost" : "badge-found"}">${item.type === "lost" ? "Lost" : "Found"}</span>`;
  return `
    <article class="tag-card" data-id="${item.id}">
      <div class="tag-thumb">${item.image ? `<img src="${item.image}" alt="">` : placeholderIcon()}</div>
      <div class="tag-badges">${statusBadge}<span class="badge badge-category">${item.category}</span></div>
      <h3>${escapeHTML(item.title)}</h3>
      <p class="tag-meta">${escapeHTML(item.location)} · ${formatDate(item.date)}</p>
      <div class="tag-footer"><span>#${item.id}</span><span>View →</span></div>
    </article>`;
}

function escapeHTML(str){
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}
function formatDate(iso){
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { month:"short", day:"numeric", year:"numeric" });
}

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function attachTagCardHandlers(container){
  container.querySelectorAll(".tag-card").forEach(card=>{
    card.addEventListener("click", ()=> openItemModal(card.dataset.id));
    if(prefersReducedMotion) return;
    card.addEventListener("mousemove", (e)=>{
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      card.style.transform = `perspective(600px) rotateX(${(-y*7).toFixed(2)}deg) rotateY(${(x*7).toFixed(2)}deg) translateY(-3px)`;
    });
    card.addEventListener("mouseleave", ()=>{
      card.style.transform = "";
    });
  });
}

/* ---------------- home view ---------------- */
function animateCount(el, target, suffix){
  suffix = suffix || "";
  const duration = 700;
  const start = performance.now();
  const from = 0;
  function step(now){
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(from + (target - from) * eased) + suffix;
    if(p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

async function renderStats(){
  let stats = { total_items: 0, active_items: 0, recovery_rate: 0 };
  try { stats = await Api.getStats(); } catch(e){ toast("Couldn't load stats — is the backend running?", "error"); }
  const nums = document.querySelectorAll("#statStrip b");
  const values = [stats.total_items, stats.active_items, stats.recovery_rate];
  const suffixes = ["", "", "%"];
  nums.forEach((el,i)=> animateCount(el, values[i], suffixes[i]));
}

async function renderRecentItems(){
  const grid = document.getElementById("recentItemsGrid");
  let recent = [];
  try { recent = normalizeItems(await Api.listItems({ sort: "new" })).slice(0,4); }
  catch(e){ toast("Couldn't load recent items — is the backend running?", "error"); }
  grid.innerHTML = recent.map(tagCardHTML).join("");
  attachTagCardHandlers(grid);
}

/* ---------------- category chips ---------------- */
function renderCategoryChips(){
  const row = document.getElementById("categoryChips");
  const activeCat = document.getElementById("filterCategory").value;
  row.innerHTML = [`<button type="button" class="chip${!activeCat ? " active" : ""}" data-cat="">All</button>`]
    .concat(CATEGORIES.map(cat => `<button type="button" class="chip${activeCat===cat ? " active" : ""}" data-cat="${cat}">${cat}</button>`))
    .join("");
  row.querySelectorAll(".chip").forEach(chip=>{
    chip.addEventListener("click", ()=>{
      document.getElementById("filterCategory").value = chip.dataset.cat;
      renderBrowse();
    });
  });
}

/* ---------------- browse view ---------------- */
async function renderBrowse(){
  const keyword = document.getElementById("filterKeyword").value || "";
  const status = document.getElementById("filterStatus").value;
  const category = document.getElementById("filterCategory").value;
  const location = document.getElementById("filterLocation").value;
  const sort = document.getElementById("filterSort").value;

  renderCategoryChips();

  let results = [];
  try{
    results = normalizeItems(await Api.listItems({
      keyword, type: status, category, location, sort,
    }));
  }catch(e){
    toast("Couldn't load items — is the backend running?", "error");
  }

  document.getElementById("resultCount").textContent = `${results.length} item${results.length===1?"":"s"} found`;
  const grid = document.getElementById("browseGrid");
  grid.innerHTML = results.length
    ? results.map(tagCardHTML).join("")
    : `<div class="empty-state">No items match those filters yet. Try widening your search, or <button class="link-btn" data-view="report-lost">report a lost item</button>.</div>`;
  attachTagCardHandlers(grid);
  grid.querySelectorAll("[data-view]").forEach(el=> el.addEventListener("click", ()=> showView(el.dataset.view)));
}

["filterKeyword","filterStatus","filterCategory","filterLocation","filterSort"].forEach(id=>{
  document.getElementById(id).addEventListener("input", renderBrowse);
  document.getElementById(id).addEventListener("change", renderBrowse);
});
document.getElementById("clearFilters").addEventListener("click", ()=>{
  document.getElementById("filterForm").reset();
  renderBrowse();
});
document.getElementById("filterForm").addEventListener("submit", e=> e.preventDefault());

document.getElementById("heroSearchForm").addEventListener("submit", (e)=>{
  e.preventDefault();
  const kw = document.getElementById("heroSearchInput").value;
  const cat = document.getElementById("heroSearchCategory").value;
  hideSuggestions();
  showView("browse");
  document.getElementById("filterKeyword").value = kw;
  document.getElementById("filterCategory").value = cat;
  renderBrowse();
});

/* ---------------- live search suggestions ---------------- */
const heroInput = document.getElementById("heroSearchInput");
const suggestPanel = document.getElementById("heroSuggestions");
let suggestIndex = -1;

function hideSuggestions(){ suggestPanel.hidden = true; suggestPanel.innerHTML = ""; suggestIndex = -1; }

let suggestDebounce;
function renderSuggestions(query){
  clearTimeout(suggestDebounce);
  suggestDebounce = setTimeout(()=> fetchSuggestions(query), 200);
}

async function fetchSuggestions(query){
  const q = query.trim();
  if(!q){ hideSuggestions(); return; }
  let matches = [];
  try { matches = normalizeItems(await Api.listItems({ keyword: q })).slice(0, 5); }
  catch(e){ hideSuggestions(); return; }

  if(!matches.length){
    suggestPanel.innerHTML = `<div class="suggest-empty">No matches for "${escapeHTML(query)}" yet.</div>`;
    suggestPanel.hidden = false;
    return;
  }

  suggestPanel.innerHTML = matches.map((item, i)=> `
    <div class="suggest-row" data-id="${item.id}" data-index="${i}">
      <div class="suggest-thumb">${item.image ? `<img src="${item.image}" alt="">` : placeholderIcon()}</div>
      <div class="suggest-info">
        <b>${escapeHTML(item.title)}</b>
        <span>${item.type === "lost" ? "Lost" : "Found"} · ${escapeHTML(item.location)}</span>
      </div>
    </div>`).join("") + `<div class="suggest-footer" id="seeAllResults">See all results for "${escapeHTML(query)}" →</div>`;
  suggestPanel.hidden = false;
  suggestIndex = -1;

  suggestPanel.querySelectorAll(".suggest-row").forEach(row=>{
    row.addEventListener("click", ()=>{
      hideSuggestions();
      openItemModal(row.dataset.id);
    });
  });
  document.getElementById("seeAllResults").addEventListener("click", ()=>{
    document.getElementById("heroSearchForm").dispatchEvent(new Event("submit", { cancelable:true }));
  });
}

heroInput.addEventListener("input", ()=> renderSuggestions(heroInput.value));
heroInput.addEventListener("focus", ()=>{ if(heroInput.value) renderSuggestions(heroInput.value); });
document.addEventListener("click", (e)=>{
  if(!e.target.closest(".hero-search-wrap")) hideSuggestions();
});
heroInput.addEventListener("keydown", (e)=>{
  const rows = [...suggestPanel.querySelectorAll(".suggest-row")];
  if(!rows.length) return;
  if(e.key === "ArrowDown"){
    e.preventDefault();
    suggestIndex = Math.min(rows.length - 1, suggestIndex + 1);
    rows.forEach((r,i)=> r.classList.toggle("active", i === suggestIndex));
    rows[suggestIndex].scrollIntoView({ block:"nearest" });
  } else if(e.key === "ArrowUp"){
    e.preventDefault();
    suggestIndex = Math.max(0, suggestIndex - 1);
    rows.forEach((r,i)=> r.classList.toggle("active", i === suggestIndex));
  } else if(e.key === "Enter" && suggestIndex >= 0){
    e.preventDefault();
    rows[suggestIndex].click();
  } else if(e.key === "Escape"){
    hideSuggestions();
  }
});

/* ---------------- item detail modal ---------------- */
async function openItemModal(id){
  let item;
  try { item = normalizeItem(await Api.getItem(id)); }
  catch(e){ toast("Couldn't load that item.", "error"); return; }
  if(!item) return;
  const body = document.getElementById("itemModalBody");
  const statusBadge = item.status === "returned"
    ? `<span class="badge badge-returned">Returned to owner</span>`
    : item.status === "claimed"
    ? `<span class="badge badge-claimed">Claimed</span>`
    : `<span class="badge ${item.type === "lost" ? "badge-lost" : "badge-found"}">${item.type === "lost" ? "Lost item" : "Found item"}</span>`;

  let actionHTML;
  if(item.status === "returned"){
    actionHTML = `<p class="form-hint">This item has already been returned to its owner.</p>`;
  } else if(item.type === "found"){
    // Found item — Workflow A (claim / admin-verify / handover). Filled in asynchronously below.
    actionHTML = `<div id="foundWorkflowPanel"><p class="form-hint">Loading claim status…</p></div>`;
  } else {
    // Lost item — Workflow B (finder response / handover). Filled in asynchronously below.
    actionHTML = `<div id="lostWorkflowPanel"><p class="form-hint">Loading recovery status…</p></div>`;
  }

  body.innerHTML = `
    <div class="tag-thumb">${item.image ? `<img src="${item.image}" alt="">` : placeholderIcon()}</div>
    <div class="tag-badges" style="margin-left:0;margin-top:14px;">${statusBadge}<span class="badge badge-category">${item.category}</span></div>
    <h2>${escapeHTML(item.title)}</h2>
    <p>${escapeHTML(item.description)}</p>
    <dl class="item-detail-grid">
      <div><dt>Tag ID</dt><dd>#${item.id}</dd></div>
      <div><dt>${item.type==="lost"?"Last seen":"Found at"}</dt><dd>${escapeHTML(item.location)}</dd></div>
      <div><dt>Date</dt><dd>${formatDate(item.date)}</dd></div>
      ${item.heldAt ? `<div><dt>Currently held at</dt><dd>${escapeHTML(item.heldAt)}</dd></div>` : ""}
    </dl>
    ${actionHTML}
  `;
  document.getElementById("itemModal").hidden = false;

  if(item.type === "found" && item.status !== "returned"){
    renderFoundWorkflowPanel(item);
  }
  if(item.type === "lost" && item.status !== "returned"){
    renderLostWorkflowPanel(item);
  }
}

/* ---------------- found-item workflow panel (Workflow A: claim -> approve -> handover) ---------------- */
async function renderFoundWorkflowPanel(item){
  const panel = document.getElementById("foundWorkflowPanel");
  if(!panel) return;

  if(!state.currentUser){
    panel.innerHTML = `<button class="btn btn-primary btn-wide" id="startClaimBtn">Claim Item</button>`;
    document.getElementById("startClaimBtn").addEventListener("click", ()=> requireLogin("submit a claim"));
    return;
  }

  const isFinder = item.reporter && item.reporter.id === state.currentUser.id;

  if(isFinder){
    try{
      const all = await Api.getClaimsOnMyItems();
      const mine = all.filter(c => c.item === item.id);
      panel.innerHTML = mine.length ? mine.map(claimFeedbackRowHTML).join("") : `<p class="form-hint">No one has claimed this item yet.</p>`;
      attachClaimFeedbackHandlersIn(panel, ()=> renderFoundWorkflowPanel(item));
    }catch(e){
      panel.innerHTML = `<p class="form-hint">Couldn't load claims for this item.</p>`;
    }
    return;
  }

  try{
    const mine = await Api.listMyClaims();
    const existing = mine.find(c => c.item === item.id && c.status !== "rejected" && c.handover_status !== "declined");
    if(existing){
      panel.innerHTML = myClaimRowHTML(existing);
      attachMyClaimHandlers(panel, ()=> renderFoundWorkflowPanel(item));
    } else {
      panel.innerHTML = `<button class="btn btn-primary btn-wide" id="startClaimBtn">Claim Item</button>`;
      document.getElementById("startClaimBtn").addEventListener("click", ()=>{
        closeModal("itemModal");
        openClaimModal(item.id);
      });
    }
  }catch(e){
    panel.innerHTML = `<button class="btn btn-primary btn-wide" id="startClaimBtn">Claim Item</button>`;
    document.getElementById("startClaimBtn").addEventListener("click", ()=>{
      closeModal("itemModal");
      openClaimModal(item.id);
    });
  }
}

/* ---------------- lost-item workflow panel (Workflow B) ---------------- */
async function renderLostWorkflowPanel(item){
  const panel = document.getElementById("lostWorkflowPanel");
  if(!panel) return;

  if(!state.currentUser){
    panel.innerHTML = `<button class="btn btn-primary btn-wide" id="startFinderResponseBtn">I Have This Item</button>`;
    document.getElementById("startFinderResponseBtn").addEventListener("click", ()=> requireLogin("say you have this item"));
    return;
  }

  const isOwner = item.reporter && item.reporter.id === state.currentUser.id;

  if(isOwner){
    try{
      const all = await Api.getFinderResponsesOnMyLostItems();
      const mine = all.filter(r => r.lost_item === item.id);
      panel.innerHTML = mine.length ? mine.map(finderResponseOwnerCardHTML).join("") : `<p class="form-hint">No one has reported having this item yet.</p>`;
      attachOwnerFinderResponseHandlers(panel, item);
    }catch(e){
      panel.innerHTML = `<p class="form-hint">Couldn't load finder responses for this item.</p>`;
    }
    return;
  }

  // Non-owner: show their own response status if they've already responded, otherwise the "I Have This Item" button.
  try{
    const mine = await Api.getMyFinderResponses();
    const existing = mine.find(r => r.lost_item === item.id && r.admin_status !== "rejected" && r.owner_status !== "declined");
    if(existing){
      panel.innerHTML = finderResponseFinderCardHTML(existing);
    } else {
      panel.innerHTML = `<button class="btn btn-primary btn-wide" id="startFinderResponseBtn">I Have This Item</button>`;
      document.getElementById("startFinderResponseBtn").addEventListener("click", ()=>{
        closeModal("itemModal");
        openFinderResponseModal(item.id, item.title);
      });
    }
  }catch(e){
    panel.innerHTML = `<button class="btn btn-primary btn-wide" id="startFinderResponseBtn">I Have This Item</button>`;
    document.getElementById("startFinderResponseBtn").addEventListener("click", ()=>{
      closeModal("itemModal");
      openFinderResponseModal(item.id, item.title);
    });
  }
}

function finderResponseAdminStatusBadge(r){
  if(r.admin_status === "pending") return `<span class="badge badge-pending">Waiting for admin verification</span>`;
  if(r.admin_status === "rejected") return `<span class="badge badge-rejected">Not verified</span>`;
  return `<span class="badge badge-approved">Finder verified ✓</span>`;
}

function handoverStatusBadge(r){
  if(r.handover_status === "completed") return `<span class="badge badge-returned">Returned ✓</span>`;
  if(r.handover_status === "pending") return `<span class="badge badge-claimed">Handover pending</span>`;
  if(r.owner_status === "declined") return `<span class="badge badge-rejected">Declined</span>`;
  return "";
}

/* Owner's view of a single finder response on their lost item. */
function finderResponseOwnerCardHTML(r){
  if(r.admin_status !== "verified"){
    return `<div class="list-row verification-review" data-response="${r.id}">
      <p><b>A user has reported having your lost item.</b></p>
      <p class="form-hint" style="margin:4px 0 0;">Status: ${finderResponseAdminStatusBadge(r)}</p>
    </div>`;
  }
  if(r.owner_status === "waiting"){
    return `<div class="list-row verification-review" data-response="${r.id}">
      <p><b>Finder Verified ✓</b></p>
      <p class="form-hint">The administrator has verified that this finder appears to possess your lost item.</p>
      <p><b>Finder location:</b> ${escapeHTML(r.finder_location || "")}</p>
      <p><b>Contact:</b> ${escapeHTML(r.finder_phone || "")}</p>
      ${r.additional_information ? `<p><b>Additional info:</b> ${escapeHTML(r.additional_information)}</p>` : ""}
      <div class="reporter-feedback-actions" style="margin-top:8px;">
        <button class="btn btn-sm btn-approve" data-accept-handover="${r.id}">Accept Handover</button>
        <button class="btn btn-sm btn-reject" data-decline-handover="${r.id}">Decline</button>
      </div>
    </div>`;
  }
  if(r.owner_status === "accepted" && r.handover_status === "pending"){
    return `<div class="list-row verification-review" data-response="${r.id}">
      <p><b>Handover Pending</b></p>
      <p class="form-hint">You've accepted the handover. Once you physically receive the item, confirm below.</p>
      <p><b>Finder location:</b> ${escapeHTML(r.finder_location || "")}</p>
      <p><b>Contact:</b> ${escapeHTML(r.finder_phone || "")}</p>
      <button class="btn btn-sm btn-approve" data-confirm-receipt="${r.id}" style="margin-top:8px;">Confirm I Received My Item</button>
    </div>`;
  }
  if(r.handover_status === "completed"){
    return `<div class="list-row verification-review" data-response="${r.id}"><p><b>Returned ✓</b> This item has been returned to you.</p></div>`;
  }
  if(r.owner_status === "declined"){
    return `<div class="list-row verification-review" data-response="${r.id}"><p><b>Declined</b> — you declined this handover.</p></div>`;
  }
  return "";
}

function attachOwnerFinderResponseHandlers(panel, item){
  panel.querySelectorAll("[data-accept-handover]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{
        await Api.acceptHandover(btn.dataset.acceptHandover);
        toast("Handover accepted. Arrange collection with the finder.", "success");
        renderLostWorkflowPanel(item);
      }catch(err){
        toast(err.message || "Couldn't accept the handover.", "error");
        btn.disabled = false;
      }
    });
  });
  panel.querySelectorAll("[data-decline-handover]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{
        await Api.declineHandover(btn.dataset.declineHandover);
        toast("Handover declined.", "info");
        renderLostWorkflowPanel(item);
      }catch(err){
        toast(err.message || "Couldn't decline the handover.", "error");
        btn.disabled = false;
      }
    });
  });
  panel.querySelectorAll("[data-confirm-receipt]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{
        await Api.confirmReceipt(btn.dataset.confirmReceipt);
        confettiBurst(btn);
        toast("Marked as returned. Glad it's back with you!", "success");
        renderLostWorkflowPanel(item);
        renderRecentItems();
        renderStats();
      }catch(err){
        toast(err.message || "Couldn't confirm receipt.", "error");
        btn.disabled = false;
      }
    });
  });
}

/* Finder's own view of a response they submitted. */
function finderResponseFinderCardHTML(r){
  return `<div class="list-row verification-review">
    <p><b>Your response has been submitted.</b></p>
    <p style="margin-top:6px;">Admin verification: ${finderResponseAdminStatusBadge(r)}</p>
    ${r.admin_status === "verified" ? `<p>Owner: ${r.owner_status === "waiting" ? `<span class="badge badge-pending">Waiting on owner</span>` : r.owner_status === "accepted" ? `<span class="badge badge-approved">Accepted</span>` : `<span class="badge badge-rejected">Declined</span>`}</p>` : ""}
    ${r.handover_status !== "not_started" ? `<p>Handover: ${handoverStatusBadge(r)}</p>` : ""}
  </div>`;
}

/* ---------------- finder response modal ("I Have This Item") ---------------- */
let finderResponseTargetId = null;
function openFinderResponseModal(itemId, itemTitle){
  if(!requireLogin("say you have this item")) return;
  finderResponseTargetId = itemId;
  document.getElementById("finderResponseItemTitle").textContent = itemTitle ? `For "${itemTitle}" · #${itemId}` : `For #${itemId}`;
  document.getElementById("finderResponseForm").reset();
  document.getElementById("finderResponseModal").hidden = false;
}

document.getElementById("finderResponseForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const fd = new FormData(e.target);
  fd.set("lost_item", finderResponseTargetId);
  const fileInput = e.target.querySelector('input[name="proof"]');
  if(!fileInput.files.length) fd.delete("proof");
  const submitBtn = e.target.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try{
    await Api.createFinderResponse(fd);
    closeModal("finderResponseModal");
    toast("Response submitted — an admin will review it shortly.", "success");
  }catch(err){
    toast(err.message || "Couldn't submit that response.", "error");
  }finally{
    submitBtn.disabled = false;
  }
});

/* ---------------- claim modal ---------------- */
let claimTargetId = null;
async function openClaimModal(itemId){
  if(!requireLogin("submit a claim")) return;
  claimTargetId = itemId;
  let item;
  try { item = await Api.getItem(itemId); } catch(e){ item = null; }
  document.getElementById("claimItemTitle").textContent = item ? `For "${item.title}" · #${item.id}` : `For #${itemId}`;
  document.getElementById("claimForm").reset();
  document.getElementById("claimModal").hidden = false;
}

document.getElementById("claimForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const fd = new FormData(e.target);
  const submitBtn = e.target.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try{
    await Api.createClaim({
      item: claimTargetId,
      proof: fd.get("proof"),
      claim_reason: fd.get("claim_reason"),
      identifying_information: fd.get("identifying_information"),
      contact: fd.get("contact"),
    });
    closeModal("claimModal");
    toast("Claim submitted — an admin will review it shortly.", "success");
    refreshAdminNav();
  }catch(err){
    toast(err.message || "Couldn't submit that claim.", "error");
  }finally{
    submitBtn.disabled = false;
  }
});

/* ---------------- report forms: drag-and-drop image upload ---------------- */
function setupImagePreview(formId, previewId, dropzoneId, fileInputId){
  const preview = document.getElementById(previewId);
  const dropzone = document.getElementById(dropzoneId);
  const fileInput = document.getElementById(fileInputId);
  const img = preview.querySelector("img");
  let dataUrl = null;
  let rawFile = null;

  function loadFile(file){
    if(!file || !file.type.startsWith("image/")){
      toast("Please choose an image file.", "error");
      return;
    }
    rawFile = file;
    const reader = new FileReader();
    reader.onload = ()=>{
      dataUrl = reader.result;
      img.src = dataUrl;
      preview.hidden = false;
      dropzone.hidden = true;
    };
    reader.readAsDataURL(file);
  }

  dropzone.addEventListener("click", ()=> fileInput.click());
  dropzone.addEventListener("keydown", (e)=>{ if(e.key === "Enter" || e.key === " "){ e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener("change", ()=> loadFile(fileInput.files[0]));

  ["dragenter","dragover"].forEach(evt=>{
    dropzone.addEventListener(evt, (e)=>{ e.preventDefault(); dropzone.classList.add("dragover"); });
  });
  ["dragleave","drop"].forEach(evt=>{
    dropzone.addEventListener(evt, (e)=>{ e.preventDefault(); dropzone.classList.remove("dragover"); });
  });
  dropzone.addEventListener("drop", (e)=>{
    const file = e.dataTransfer.files[0];
    if(file) loadFile(file);
  });

  preview.querySelector(".remove-image").addEventListener("click", ()=>{
    dataUrl = null;
    rawFile = null;
    fileInput.value = "";
    preview.hidden = true;
    dropzone.hidden = false;
  });

  return {
    get: () => dataUrl,
    getFile: () => rawFile,
    reset: () => { dataUrl = null; rawFile = null; fileInput.value = ""; preview.hidden = true; dropzone.hidden = false; }
  };
}

const lostImage = setupImagePreview("lostForm", "lostImagePreview", "lostDropzone", "lostFileInput");
const foundImage = setupImagePreview("foundForm", "foundImagePreview", "foundDropzone", "foundFileInput");

document.getElementById("lostForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  if(!requireLogin("report a lost item")) return;
  const fd = new FormData(e.target);
  fd.set("type", "lost");
  const file = lostImage.getFile();
  if(file) fd.set("image", file); else fd.delete("image");

  try{
    const item = await Api.createItem(fd);
    e.target.reset();
    lostImage.reset();
    document.getElementById("lostMatchPanel").hidden = true;
    toast(`Lost report saved as tag #${item.id}`, "success");
    showView("browse");
  }catch(err){
    toast(err.message || "Couldn't submit that report.", "error");
  }
});

document.getElementById("foundForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  if(!requireLogin("report a found item")) return;
  const fd = new FormData(e.target);
  fd.set("type", "found");
  // The API field is `held_at`; the form input is named `heldAt`.
  fd.set("held_at", fd.get("heldAt"));
  fd.delete("heldAt");
  const file = foundImage.getFile();
  if(file) fd.set("image", file); else fd.delete("image");

  try{
    const item = await Api.createItem(fd);
    e.target.reset();
    foundImage.reset();
    document.getElementById("foundMatchPanel").hidden = true;
    toast(`Found report saved as tag #${item.id}`, "success");
    showView("browse");
  }catch(err){
    toast(err.message || "Couldn't submit that report.", "error");
  }
});

/* ---------------- smart match suggestions while reporting ---------------- */
function setupMatchSuggestions(formId, panelId, listId, oppositeType){
  const form = document.getElementById(formId);
  const panel = document.getElementById(panelId);
  const list = document.getElementById(listId);
  const titleInput = form.querySelector('[name="title"]');
  const categorySelect = form.querySelector('[name="category"]');

  function score(item, title, category){
    let s = 0;
    if(category && item.category === category) s += 3;
    const words = title.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    const text = (item.title + " " + item.description).toLowerCase();
    words.forEach(w => { if(text.includes(w)) s += 1; });
    return s;
  }

  async function update(){
    const title = titleInput.value.trim();
    const category = categorySelect.value;
    if(title.length < 3 && !category){ panel.hidden = true; return; }

    let pool = [];
    try { pool = normalizeItems(await Api.listItems({ type: oppositeType })); }
    catch(e){ panel.hidden = true; return; }

    const candidates = pool
      .map(i => ({ item:i, s: score(i, title, category) }))
      .filter(x => x.s > 0)
      .sort((a,b)=> b.s - a.s)
      .slice(0, 4);

    if(!candidates.length){ panel.hidden = true; return; }

    list.innerHTML = candidates.map(({item})=> `
      <div class="match-chip" data-id="${item.id}">
        <div class="suggest-thumb">${item.image ? `<img src="${item.image}" alt="">` : placeholderIcon()}</div>
        <b>${escapeHTML(item.title)}</b>
        <span>#${item.id} · ${escapeHTML(item.location)}</span>
      </div>`).join("");
    list.querySelectorAll(".match-chip").forEach(chip=>{
      chip.addEventListener("click", ()=> openItemModal(chip.dataset.id));
    });
    panel.hidden = false;
  }

  let debounceTimer;
  const debouncedUpdate = ()=>{ clearTimeout(debounceTimer); debounceTimer = setTimeout(update, 250); };
  titleInput.addEventListener("input", debouncedUpdate);
  categorySelect.addEventListener("change", update);
}
setupMatchSuggestions("lostForm", "lostMatchPanel", "lostMatchList", "found");
setupMatchSuggestions("foundForm", "foundMatchPanel", "foundMatchList", "lost");

/* ---------------- my claims / reports ---------------- */
document.querySelectorAll('#view-my-claims .tab-btn').forEach(btn=>{
  btn.addEventListener("click", ()=>{
    document.querySelectorAll('#view-my-claims .tab-btn').forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("myClaimsList").hidden = btn.dataset.tab !== "claims";
    document.getElementById("myReportsList").hidden = btn.dataset.tab !== "reports";
    document.getElementById("myFinderResponsesList").hidden = btn.dataset.tab !== "finder-responses";
  });
});

async function renderMyClaims(){
  if(!state.currentUser){
    document.getElementById("myClaimsList").innerHTML = `<div class="empty-state">Log in to see your claims and reports.</div>`;
    document.getElementById("myReportsList").innerHTML = "";
    document.getElementById("myFinderResponsesList").innerHTML = "";
    return;
  }

  try{
    const myClaims = await Api.listMyClaims();  // API already scopes this to the caller
    document.getElementById("myClaimsList").innerHTML = myClaims.length
      ? myClaims.map(myClaimRowHTML).join("")
      : `<div class="empty-state">You haven't submitted any claims yet.</div>`;
    attachMyClaimHandlers();
  }catch(e){
    document.getElementById("myClaimsList").innerHTML = `<div class="empty-state">Couldn't load your claims.</div>`;
  }

  try{
    const [myItemsRaw, claimsOnMyItems, finderResponsesOnMyItems] = await Promise.all([
      Api.getMyItems(),
      Api.getClaimsOnMyItems(),
      Api.getFinderResponsesOnMyLostItems(),
    ]);
    const myReports = normalizeItems(myItemsRaw);
    const claimsByItem = {};
    claimsOnMyItems.forEach(c => { (claimsByItem[c.item] = claimsByItem[c.item] || []).push(c); });
    const responsesByItem = {};
    finderResponsesOnMyItems.forEach(r => { (responsesByItem[r.lost_item] = responsesByItem[r.lost_item] || []).push(r); });

    document.getElementById("myReportsList").innerHTML = myReports.length
      ? myReports.map(i => reportRowHTML(i, claimsByItem[i.id] || [], responsesByItem[i.id] || [])).join("")
      : `<div class="empty-state">You haven't filed any reports yet.</div>`;

    attachReportRowHandlers();
  }catch(e){
    document.getElementById("myReportsList").innerHTML = `<div class="empty-state">Couldn't load your reports.</div>`;
  }

  try{
    const mine = await Api.getMyFinderResponses();
    document.getElementById("myFinderResponsesList").innerHTML = mine.length
      ? mine.map(myFinderResponseRowHTML).join("")
      : `<div class="empty-state">You haven't reported having anyone else's lost item yet.</div>`;
  }catch(e){
    document.getElementById("myFinderResponsesList").innerHTML = `<div class="empty-state">Couldn't load your finder responses.</div>`;
  }
}

function myClaimRowHTML(c){
  const meta = `Tag #${c.item} · Filed ${formatDate(c.date)}`;
  if(c.status === "pending"){
    return `<div class="list-row"><div class="list-row-main"><h4>${escapeHTML(c.item_title || "Item removed")}</h4><p>${meta}</p>
      <p style="margin-top:4px;">Claim: ${statusBadgeHTML("pending")} · Waiting for admin verification</p></div></div>`;
  }
  if(c.status === "rejected"){
    return `<div class="list-row"><div class="list-row-main"><h4>${escapeHTML(c.item_title || "Item removed")}</h4><p>${meta}</p>
      <p style="margin-top:4px;">Claim: ${statusBadgeHTML("rejected")}</p></div></div>`;
  }
  // approved
  if(c.handover_status === "waiting"){
    return `<div class="list-row verification-review" data-claim="${c.id}">
      <h4>${escapeHTML(c.item_title || "Item removed")}</h4><p>${meta}</p>
      <p style="margin-top:4px;"><b>Claim Approved ✓</b></p>
      <p>Your ownership claim has been verified.</p>
      <p><b>Handover location:</b> ${escapeHTML(c.handover_location || "designated office")}</p>
      <p><b>Contact:</b> ${escapeHTML(c.handover_contact || "—")}</p>
      <p class="form-hint">Please collect the item through the approved handover process.</p>
      <div class="reporter-feedback-actions" style="margin-top:8px;">
        <button class="btn btn-sm btn-approve" data-accept-claim-handover="${c.id}">Accept Handover</button>
        <button class="btn btn-sm btn-reject" data-decline-claim-handover="${c.id}">Decline</button>
      </div>
    </div>`;
  }
  if(c.handover_status === "accepted"){
    return `<div class="list-row verification-review" data-claim="${c.id}">
      <h4>${escapeHTML(c.item_title || "Item removed")}</h4><p>${meta}</p>
      <p style="margin-top:4px;"><b>Handover Pending</b></p>
      <p><b>Handover location:</b> ${escapeHTML(c.handover_location || "designated office")}</p>
      <p><b>Contact:</b> ${escapeHTML(c.handover_contact || "—")}</p>
      <p class="form-hint">Once you've physically received the item, confirm below.</p>
      <button class="btn btn-sm btn-approve" data-confirm-claim-receipt="${c.id}" style="margin-top:8px;">Confirm I Received My Item</button>
    </div>`;
  }
  if(c.handover_status === "completed"){
    return `<div class="list-row"><div class="list-row-main"><h4>${escapeHTML(c.item_title || "Item removed")}</h4><p>${meta}</p>
      <p style="margin-top:4px;">Claim: ${statusBadgeHTML("approved")} · Handover: <span class="badge badge-returned">Completed ✓</span> · Item: <span class="badge badge-returned">Returned ✓</span></p></div></div>`;
  }
  if(c.handover_status === "declined"){
    return `<div class="list-row"><div class="list-row-main"><h4>${escapeHTML(c.item_title || "Item removed")}</h4><p>${meta}</p>
      <p style="margin-top:4px;">Claim: ${statusBadgeHTML("approved")} · Handover: <span class="badge badge-rejected">Declined</span></p></div></div>`;
  }
  return listRowHTML({ title: c.item_title || "Item removed", meta, badge: statusBadgeHTML(c.status) });
}

function attachMyClaimHandlers(container, onDone){
  const root = container || document.getElementById("myClaimsList");
  const refresh = onDone || renderMyClaims;
  root.querySelectorAll("[data-accept-claim-handover]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{ await Api.acceptClaimHandover(btn.dataset.acceptClaimHandover); toast("Handover accepted.", "success"); refresh(); }
      catch(err){ toast(err.message || "Couldn't accept the handover.", "error"); btn.disabled = false; }
    });
  });
  root.querySelectorAll("[data-decline-claim-handover]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{ await Api.declineClaimHandover(btn.dataset.declineClaimHandover); toast("Handover declined.", "info"); refresh(); }
      catch(err){ toast(err.message || "Couldn't decline the handover.", "error"); btn.disabled = false; }
    });
  });
  root.querySelectorAll("[data-confirm-claim-receipt]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{
        await Api.confirmClaimReceipt(btn.dataset.confirmClaimReceipt);
        confettiBurst(btn);
        toast("Marked as returned. Glad it's back with you!", "success");
        refresh();
        renderRecentItems();
        renderStats();
      }catch(err){ toast(err.message || "Couldn't confirm receipt.", "error"); btn.disabled = false; }
    });
  });
}

function myFinderResponseRowHTML(r){
  return `<div class="list-row">
    <div class="list-row-main">
      <h4>${escapeHTML(r.lost_item_title || "Item removed")} <span style="color:var(--slate);font-weight:400;">— #${r.lost_item}</span></h4>
      <p>Submitted ${formatDate(r.created_at.slice(0,10))}</p>
      <p style="margin-top:4px;">Admin verification: ${finderResponseAdminStatusBadge(r)}</p>
      ${r.admin_status === "verified" ? `<p>Owner: ${r.owner_status === "waiting" ? `<span class="badge badge-pending">Waiting on owner</span>` : r.owner_status === "accepted" ? `<span class="badge badge-approved">Accepted</span>` : `<span class="badge badge-rejected">Declined</span>`}</p>` : ""}
      ${r.handover_status !== "not_started" ? `<p>Handover: ${handoverStatusBadge(r)}</p>` : ""}
    </div>
  </div>`;
}

/* ---------------- "My Reports": claims/finder-responses on items I reported ---------------- */
function reportRowHTML(item, claims, finderResponses){
  if(item.type === "lost"){
    const needsInput = (finderResponses || []).some(r => r.admin_status === "verified" && r.owner_status === "waiting");
    return `<div class="list-row">
      <div class="list-row-main"><h4>${escapeHTML(item.title)}</h4><p>Tag #${item.id} · Lost · ${formatDate(item.date)}</p></div>
      <div class="list-row-actions">${statusBadgeHTML(item.status === "returned" ? "returned" : "active")}</div>
      ${(finderResponses && finderResponses.length) ? `
        <div class="list-row-extra">
          <button class="link-btn-toggle" data-toggle-claims="lost-${item.id}">
            ${finderResponses.length} finder response${finderResponses.length > 1 ? "s" : ""}${needsInput ? " · needs your input" : ""} — view
          </button>
          <div class="reporter-feedback-panel" data-claims-panel="lost-${item.id}" hidden>
            ${finderResponses.map(finderResponseOwnerCardHTML).join("")}
          </div>
        </div>` : ""}
    </div>`;
  }
  const needsInput = claims.some(c => c.status === "pending" && !c.reporter_response);
  return `<div class="list-row">
    <div class="list-row-main"><h4>${escapeHTML(item.title)}</h4><p>Tag #${item.id} · Found · ${formatDate(item.date)}</p></div>
    <div class="list-row-actions">${statusBadgeHTML(item.status === "returned" ? "returned" : "active")}</div>
    ${claims.length ? `
      <div class="list-row-extra">
        <button class="link-btn-toggle" data-toggle-claims="${item.id}">
          ${claims.length} claim${claims.length > 1 ? "s" : ""} on this item${needsInput ? " · needs your input" : ""} — view
        </button>
        <div class="reporter-feedback-panel" data-claims-panel="${item.id}" hidden>
          ${claims.map(claimFeedbackRowHTML).join("")}
        </div>
      </div>` : ""}
  </div>`;
}

function claimFeedbackRowHTML(c){
  const responseBadge = c.reporter_response === "confirms" ? `<span class="badge badge-confirmed">You confirmed</span>`
    : c.reporter_response === "disputes" ? `<span class="badge badge-disputed">You flagged this</span>`
    : "";
  const canRespond = c.status === "pending" && !c.reporter_response;
  const handoverLine = c.status === "approved" ? `<p class="claim-meta">Handover: ${
    c.handover_status === "completed" ? `<span class="badge badge-returned">Completed ✓</span>`
    : c.handover_status === "accepted" ? `<span class="badge badge-claimed">Claimant accepted · awaiting confirmation</span>`
    : c.handover_status === "declined" ? `<span class="badge badge-rejected">Claimant declined</span>`
    : `<span class="badge badge-pending">Waiting on claimant</span>`
  }</p>` : "";
  return `<div class="claim-feedback-row" data-claim-row="${c.id}">
    <p>"${escapeHTML(c.proof)}"</p>
    <p class="claim-meta">Claimed by ${escapeHTML(c.claimant.name || c.claimant.email)} · ${statusBadgeHTML(c.status)} ${responseBadge}</p>
    ${handoverLine}
    ${canRespond ? `
      <div class="reporter-feedback-actions">
        <button class="btn btn-sm btn-approve" data-feedback="confirms" data-claim="${c.id}">✓ This is the owner</button>
        <button class="btn btn-sm btn-reject" data-feedback="disputes" data-claim="${c.id}">⚠ Doesn't look right</button>
      </div>` : ""}
  </div>`;
}

function attachClaimFeedbackHandlersIn(container, onDone){
  container.querySelectorAll("[data-feedback]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      const row = btn.closest(".claim-feedback-row");
      row.querySelectorAll("button").forEach(b => b.disabled = true);
      try{
        await Api.submitReporterFeedback(btn.dataset.claim, { reporter_response: btn.dataset.feedback });
        toast(
          btn.dataset.feedback === "confirms" ? "Thanks — flagged for the admin as confirmed." : "Thanks — flagged for closer review.",
          btn.dataset.feedback === "confirms" ? "success" : "info"
        );
        if(onDone) onDone();
      }catch(err){
        toast(err.message || "Couldn't submit your response.", "error");
        row.querySelectorAll("button").forEach(b => b.disabled = false);
      }
    });
  });
}

function attachReportRowHandlers(){
  const root = document.getElementById("myReportsList");
  root.querySelectorAll("[data-toggle-claims]").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const panel = root.querySelector(`[data-claims-panel="${btn.dataset.toggleClaims}"]`);
      panel.hidden = !panel.hidden;
    });
  });
  attachClaimFeedbackHandlersIn(root, renderMyClaims);
  // Owner-side lost-item handover controls, nested inside the "My reports" finder-response panels.
  document.querySelectorAll("#myReportsList [data-accept-handover]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{ await Api.acceptHandover(btn.dataset.acceptHandover); toast("Handover accepted.", "success"); renderMyClaims(); }
      catch(err){ toast(err.message || "Couldn't accept the handover.", "error"); btn.disabled = false; }
    });
  });
  document.querySelectorAll("#myReportsList [data-decline-handover]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{ await Api.declineHandover(btn.dataset.declineHandover); toast("Handover declined.", "info"); renderMyClaims(); }
      catch(err){ toast(err.message || "Couldn't decline the handover.", "error"); btn.disabled = false; }
    });
  });
  document.querySelectorAll("#myReportsList [data-confirm-receipt]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      btn.disabled = true;
      try{
        await Api.confirmReceipt(btn.dataset.confirmReceipt);
        confettiBurst(btn);
        toast("Marked as returned. Glad it's back with you!", "success");
        renderMyClaims();
        renderRecentItems();
        renderStats();
      }catch(err){ toast(err.message || "Couldn't confirm receipt.", "error"); btn.disabled = false; }
    });
  });
}

function statusBadgeHTML(status){
  const map = {
    pending: ["badge-pending","Pending review"],
    approved: ["badge-approved","Approved"],
    rejected: ["badge-rejected","Rejected"],
    claimed: ["badge-claimed","Claimed · awaiting handover"],
    returned: ["badge-returned","Returned"],
    active: ["badge-found","Active"]
  };
  const [cls,label] = map[status] || ["badge-category", status];
  return `<span class="badge ${cls}">${label}</span>`;
}

function listRowHTML({title, meta, badge, actions=""}){
  return `<div class="list-row">
    <div class="list-row-main"><h4>${escapeHTML(title)}</h4><p>${meta}</p></div>
    <div class="list-row-actions">${badge}${actions}</div>
  </div>`;
}

/* ---------------- admin ---------------- */
async function refreshAdminNav(){
  const isAdmin = state.currentUser && state.currentUser.role === "admin";
  const link = document.getElementById("adminNavLink");
  link.hidden = !isAdmin;
  if(!isAdmin) return;
  try{
    const pending = await Api.getPendingClaims();
    link.classList.toggle("nav-pulse", pending.length > 0);
  }catch(e){ /* leave as-is */ }
}

async function renderAdmin(){
  if(!state.currentUser || state.currentUser.role !== "admin"){
    showView("home");
    toast("Admin access only.");
    return;
  }

  let stats = { total_items: 0, active_items: 0, recovery_rate: 0 };
  let pendingClaims = [];
  let allClaims = [];
  let pendingFinderResponses = [];
  try{
    [stats, pendingClaims, allClaims, pendingFinderResponses] = await Promise.all([
      Api.getStats(),
      Api.getPendingClaims(),
      Api.listAllClaimsForAdmin(),
      Api.getPendingFinderResponses(),
    ]);
  }catch(e){
    toast("Couldn't load admin data — is the backend running?", "error");
  }
  const approvedClaims = allClaims.filter(c => c.status === "approved" && c.handover_status !== "completed");
  const returned = stats.total_items - stats.active_items - approvedClaims.length;

  document.getElementById("adminStats").innerHTML = `
    <div class="card"><b>${stats.total_items}</b><span>Total items logged</span></div>
    <div class="card"><b>${pendingClaims.length}</b><span>Pending claims</span></div>
    <div class="card"><b>${approvedClaims.length}</b><span>Awaiting handover</span></div>
    <div class="card"><b>${Math.max(0, returned)}</b><span>Items returned</span></div>
    <div class="card"><b>${pendingFinderResponses.length}</b><span>Pending finder responses</span></div>
  `;

  const list = document.getElementById("adminClaimsList");
  list.innerHTML = pendingClaims.length ? pendingClaims.map(c=>{
    const reporterSignal = c.reporter_response === "confirms"
      ? `<span class="badge badge-confirmed">✓ Finder confirmed</span>`
      : c.reporter_response === "disputes"
      ? `<span class="badge badge-disputed">⚠ Finder flagged this</span>`
      : `<span class="badge badge-category">Finder hasn't responded</span>`;
    return `<div class="list-row" data-claim="${c.id}">
      <div class="list-row-main">
        <h4>${escapeHTML(c.item_title || "Item removed")} <span style="color:var(--slate);font-weight:400;">— #${c.item}</span></h4>
        <p>Claimant: ${escapeHTML(c.claimant.email)}</p>
        ${c.claim_reason ? `<p>Reason: ${escapeHTML(c.claim_reason)}</p>` : ""}
        <p>Proof: ${escapeHTML(c.proof)}</p>
        ${c.identifying_information ? `<p>Claimant's identifying info: ${escapeHTML(c.identifying_information)}</p>` : ""}
        ${c.verification_question ? `<div class="verification-review"><b>Private verification</b><p>Question: ${escapeHTML(c.verification_question)}</p><p>Correct answer: ${escapeHTML(c.verification_answer || "Not provided")}</p><p>Private details: ${escapeHTML(c.private_details || "Not provided")}</p></div>` : ""}
        <p style="margin-top:6px;">${reporterSignal}${c.reporter_note ? ` · "${escapeHTML(c.reporter_note)}"` : ""}</p>
      </div>
      <div class="list-row-actions">
        <button class="btn btn-sm btn-approve" data-action="approve" data-claim="${c.id}">Approve</button>
        <button class="btn btn-sm btn-reject" data-action="reject" data-claim="${c.id}">Reject</button>
      </div>
    </div>`;
  }).join("") : `<div class="empty-state">No claims waiting on review right now.</div>`;

  list.querySelectorAll("button[data-action]").forEach(btn=>{
    btn.addEventListener("click", async ()=>{
      const newStatus = btn.dataset.action === "approve" ? "approved" : "rejected";
      btn.closest(".list-row-actions").querySelectorAll("button").forEach(b=> b.disabled = true);
      try{
        await Api.updateClaimStatus(btn.dataset.claim, newStatus);
        if(newStatus === "approved") confettiBurst(btn);
        toast(`Claim ${btn.dataset.claim} ${newStatus}.`, newStatus === "approved" ? "success" : "info");
        renderAdmin();
        renderRecentItems();
        renderStats();
        refreshAdminNav();
      }catch(err){
        toast(err.message || "Couldn't update that claim.", "error");
        btn.closest(".list-row-actions").querySelectorAll("button").forEach(b=> b.disabled = false);
      }
    });
  });

  const claimedList = document.getElementById("adminClaimedList");
  if(claimedList){
    claimedList.innerHTML = approvedClaims.length ? approvedClaims.map(c=>{
      const handoverBadge = c.handover_status === "completed" ? `<span class="badge badge-returned">Returned ✓</span>`
        : c.handover_status === "accepted" ? `<span class="badge badge-claimed">Claimant accepted · waiting for receipt confirmation</span>`
        : c.handover_status === "declined" ? `<span class="badge badge-rejected">Claimant declined</span>`
        : `<span class="badge badge-pending">Waiting for claimant</span>`;
      return `<div class="list-row" data-claim="${c.id}">
        <div class="list-row-main">
          <h4>${escapeHTML(c.item_title || "Item removed")} <span style="color:var(--slate);font-weight:400;">— #${c.item}</span></h4>
          <p>Claimant: ${escapeHTML(c.claimant.name || c.claimant.email)}</p>
          <p>Handover location: ${escapeHTML(c.handover_location || "designated office")} · Contact: ${escapeHTML(c.handover_contact || "—")}</p>
          <p>Status: ${handoverBadge}</p>
        </div>
        <div class="list-row-actions">
          ${c.handover_status === "accepted" ? `<button class="btn btn-sm btn-approve" data-return-claim="${c.id}">Mark as Returned</button>` : ""}
        </div>
      </div>`;
    }).join("") : `<div class="empty-state">No approved claims are awaiting handover right now.</div>`;
    claimedList.querySelectorAll("[data-return-claim]").forEach(btn=>{
      btn.addEventListener("click", async ()=>{
        btn.disabled = true;
        try{
          await Api.markClaimReturned(btn.dataset.returnClaim);
          toast("Item marked as returned.", "success");
          renderAdmin();
          renderRecentItems();
          renderStats();
        }catch(err){
          toast(err.message || "Couldn't mark the item as returned.", "error");
          btn.disabled = false;
        }
      });
    });
  }

  const finderResponsesList = document.getElementById("adminFinderResponsesList");
  if(finderResponsesList){
    finderResponsesList.innerHTML = pendingFinderResponses.length ? pendingFinderResponses.map(r => `
      <div class="list-row" data-response="${r.id}">
        <div class="list-row-main">
          <h4>${escapeHTML(r.lost_item_title || "Item removed")} <span style="color:var(--slate);font-weight:400;">— #${r.lost_item}</span></h4>
          <p>Finder: ${escapeHTML(r.finder ? (r.finder.name || r.finder.email) : "Unknown")} · Reported by owner #${r.lost_item_reporter_id}</p>
          <p>How found: ${escapeHTML(r.how_found || "")}</p>
          <p>Item description (finder's): ${escapeHTML(r.item_description || "")}</p>
          ${r.additional_information ? `<p>Additional info: ${escapeHTML(r.additional_information)}</p>` : ""}
          <div class="verification-review">
            <b>Private finder details</b>
            <p>Location: ${escapeHTML(r.finder_location || "")}</p>
            <p>Address: ${escapeHTML(r.finder_address || "")}</p>
            <p>Phone: ${escapeHTML(r.finder_phone || "")}</p>
            ${r.proof ? `<p><a href="${r.proof}" target="_blank" rel="noopener">View uploaded proof</a></p>` : ""}
          </div>
        </div>
        <div class="list-row-actions">
          <button class="btn btn-sm btn-approve" data-fr-action="verify" data-response="${r.id}">Verify Finder</button>
          <button class="btn btn-sm btn-reject" data-fr-action="reject" data-response="${r.id}">Reject Response</button>
        </div>
      </div>`).join("") : `<div class="empty-state">No finder responses waiting on review right now.</div>`;

    finderResponsesList.querySelectorAll("button[data-fr-action]").forEach(btn=>{
      btn.addEventListener("click", async ()=>{
        btn.closest(".list-row-actions").querySelectorAll("button").forEach(b=> b.disabled = true);
        try{
          if(btn.dataset.frAction === "verify"){
            await Api.verifyFinderResponse(btn.dataset.response);
            toast("Finder verified — the owner has been notified.", "success");
          } else {
            await Api.rejectFinderResponse(btn.dataset.response);
            toast("Finder response rejected.", "info");
          }
          renderAdmin();
        }catch(err){
          toast(err.message || "Couldn't update that finder response.", "error");
          btn.closest(".list-row-actions").querySelectorAll("button").forEach(b=> b.disabled = false);
        }
      });
    });
  }
}

/* ---------------- auth ---------------- */
function requireLogin(actionLabel){
  if(state.currentUser) return true;
  toast(`Log in to ${actionLabel}.`);
  openAuthModal("login");
  return false;
}

function openAuthModal(tab){
  document.getElementById("authModal").hidden = false;
  setAuthTab(tab || "login");
}
function setAuthTab(tab){
  document.querySelectorAll("[data-authtab]").forEach(b=> b.classList.toggle("active", b.dataset.authtab===tab));
  document.getElementById("loginForm").hidden = tab !== "login";
  document.getElementById("registerForm").hidden = tab !== "register";
}
document.querySelectorAll("[data-authtab]").forEach(btn=>{
  btn.addEventListener("click", ()=> setAuthTab(btn.dataset.authtab));
});

document.getElementById("loginTrigger").addEventListener("click", ()=> openAuthModal("login"));
document.getElementById("registerTrigger").addEventListener("click", ()=> openAuthModal("register"));

document.getElementById("loginForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const fd = new FormData(e.target);
  try{
    const user = await Api.login(fd.get("email").trim().toLowerCase(), fd.get("password"));
    state.currentUser = user;
    applyAuthUI();
    closeModal("authModal");
    toast(`Welcome back, ${user.name}.`, "success");
  }catch(err){
    toast(err.message || "No account matches that email and password.", "error");
  }
});

document.getElementById("registerForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const fd = new FormData(e.target);
  try{
    const user = await Api.register({
      email: fd.get("email").trim().toLowerCase(),
      password: fd.get("password"),
      name: fd.get("name"),
      role: fd.get("role"),
    });
    state.currentUser = user;
    applyAuthUI();
    closeModal("authModal");
    toast(`Account created — welcome, ${user.name}.`, "success");
  }catch(err){
    toast(err.message || "Couldn't create that account.", "error");
  }
});

document.getElementById("logoutBtn").addEventListener("click", async ()=>{
  await Api.logout();
  state.currentUser = null;
  applyAuthUI();
  showView("home");
  toast("Logged out.");
});

function applyAuthUI(){
  const loggedIn = !!state.currentUser;
  document.getElementById("loginTrigger").hidden = loggedIn;
  document.getElementById("registerTrigger").hidden = loggedIn;
  document.getElementById("userChip").hidden = !loggedIn;
  if(loggedIn) document.getElementById("userChipName").textContent = state.currentUser.name;
  refreshAdminNav();
  refreshNotifBell();
  if(loggedIn) startNotifPolling(); else stopNotifPolling();
}

/* ---------------- notifications ---------------- */
let notifPollTimer = null;
const NOTIF_ICON = {
  claim_submitted: "📥", reporter_feedback: "🔎", claim_approved: "✅", claim_rejected: "✖️",
  item_returned: "📦",
  finder_response_submitted: "🙋", finder_response_verified: "✅", finder_response_rejected: "✖️",
  finder_response_rejected_owner: "ℹ️", handover_accepted: "🤝", handover_declined: "✖️",
};

function startNotifPolling(){
  stopNotifPolling();
  notifPollTimer = setInterval(refreshNotifBell, 30000);
}
function stopNotifPolling(){
  if(notifPollTimer) clearInterval(notifPollTimer);
  notifPollTimer = null;
}

async function refreshNotifBell(){
  const loggedIn = !!state.currentUser;
  document.getElementById("notifBellWrap").hidden = !loggedIn;
  if(!loggedIn) return;
  try{
    const { count } = await Api.getUnreadNotificationCount();
    const badge = document.getElementById("notifBadge");
    badge.hidden = count === 0;
    badge.textContent = count > 9 ? "9+" : String(count);
  }catch(e){ /* leave badge as-is; backend may be briefly unreachable */ }
}

async function openNotifDropdown(){
  const dropdown = document.getElementById("notifDropdown");
  dropdown.hidden = false;
  const list = document.getElementById("notifList");
  list.innerHTML = `<div class="notif-empty">Loading…</div>`;
  try{
    const notifs = await Api.listNotifications();
    list.innerHTML = notifs.length ? notifs.map(n => `
      <button class="notif-item ${n.is_read ? "" : "unread"}" data-notif="${n.id}">
        <p>${NOTIF_ICON[n.kind] || "🔔"} ${escapeHTML(n.message)}</p>
        <span>${new Date(n.created_at).toLocaleString(undefined, { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" })}</span>
      </button>`).join("") : `<div class="notif-empty">You're all caught up.</div>`;

    list.querySelectorAll("[data-notif]").forEach(btn=>{
      btn.addEventListener("click", async ()=>{
        if(!btn.classList.contains("unread")) return;
        btn.classList.remove("unread");
        try{ await Api.markNotificationRead(btn.dataset.notif); refreshNotifBell(); }
        catch(e){ /* non-critical */ }
      });
    });
  }catch(e){
    list.innerHTML = `<div class="notif-empty">Couldn't load notifications.</div>`;
  }
}

document.getElementById("notifBellBtn").addEventListener("click", (e)=>{
  e.stopPropagation();
  const dropdown = document.getElementById("notifDropdown");
  if(dropdown.hidden) openNotifDropdown();
  else dropdown.hidden = true;
});
document.getElementById("notifMarkAllBtn").addEventListener("click", async (e)=>{
  e.stopPropagation();
  try{
    await Api.markAllNotificationsRead();
    document.querySelectorAll(".notif-item").forEach(el=> el.classList.remove("unread"));
    refreshNotifBell();
    toast("All caught up.", "success");
  }catch(err){ toast(err.message || "Couldn't mark notifications read.", "error"); }
});
document.addEventListener("click", (e)=>{
  const wrap = document.getElementById("notifBellWrap");
  if(!wrap.hidden && !wrap.contains(e.target)) document.getElementById("notifDropdown").hidden = true;
});

/* ---------------- modals (generic close) ---------------- */
function closeModal(id){ document.getElementById(id).hidden = true; }
document.querySelectorAll("[data-close]").forEach(btn=>{
  btn.addEventListener("click", ()=> closeModal(btn.dataset.close));
});
document.querySelectorAll(".modal-backdrop").forEach(backdrop=>{
  backdrop.addEventListener("click", (e)=>{
    if(e.target === backdrop) backdrop.hidden = true;
  });
});
document.addEventListener("keydown", (e)=>{
  if(e.key === "Escape") document.querySelectorAll(".modal-backdrop").forEach(m=> m.hidden = true);
});

/* ---------------- init ---------------- */
async function init(){
  // Restore the logged-in user if we still hold a valid token (survives page reloads).
  state.currentUser = await Api.me();
  applyAuthUI();

  await populateCategorySelects();
  renderStats();
  renderRecentItems();
  showView("home");
}
init();
