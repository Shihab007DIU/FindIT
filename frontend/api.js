/* ==========================================================
   FindIt — API adapter
   Talks to the Django REST backend. Everything else in
   script.js calls these functions instead of touching
   localStorage directly.
   ========================================================== */

// Change this if your backend runs somewhere other than the
// Django dev-server default.
const API_BASE = "http://127.0.0.1:8000/api";

const TOKEN_KEY = "findit_token";

function getToken(){ return localStorage.getItem(TOKEN_KEY); }
function setToken(t){ if(t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); }

/**
 * Core request helper.
 * - Adds the Authorization header automatically when a token is stored.
 * - JSON-encodes plain object bodies; leaves FormData (file uploads) alone.
 * - Throws an Error with .status and .data on non-2xx responses, so callers
 *   can show the same field-level messages the old inline validation showed.
 */
async function apiFetch(path, { method = "GET", body, auth = true, isForm = false } = {}){
  const headers = {};
  if(!isForm) headers["Content-Type"] = "application/json";
  const token = getToken();
  if(auth && token) headers["Authorization"] = `Token ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : (isForm ? body : JSON.stringify(body)),
  });

  if(res.status === 204) return null;

  let data = null;
  try { data = await res.json(); } catch(e) { /* empty body */ }

  if(!res.ok){
    const err = new Error((data && (data.detail || firstErrorMessage(data))) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// DRF validation errors come back as {field: ["msg", ...]}; grab the first one.
function firstErrorMessage(data){
  if(!data || typeof data !== "object") return null;
  const firstKey = Object.keys(data)[0];
  if(!firstKey) return null;
  const val = data[firstKey];
  return Array.isArray(val) ? val[0] : String(val);
}

const Api = {
  // ---- auth ----
  async register({ name, email, password, role }){
    const data = await apiFetch("/auth/register/", { method: "POST", auth: false, body: { name, email, password, role } });
    setToken(data.token);
    return data.user;
  },
  async login(email, password){
    const data = await apiFetch("/auth/login/", { method: "POST", auth: false, body: { email, password } });
    setToken(data.token);
    return data.user;
  },
  async logout(){
    try { await apiFetch("/auth/logout/", { method: "POST" }); } catch(e){ /* token may already be invalid */ }
    setToken(null);
  },
  async me(){
    if(!getToken()) return null;
    try { return await apiFetch("/auth/me/"); }
    catch(e){ setToken(null); return null; }
  },

  // ---- items ----
  listItems(params = {}){
    const qs = new URLSearchParams(Object.entries(params).filter(([,v]) => v !== "" && v != null));
    const suffix = qs.toString() ? `?${qs}` : "";
    return apiFetch(`/items/${suffix}`, { auth: false });
  },
  getItem(id){ return apiFetch(`/items/${id}/`, { auth: false }); },
  getStats(){ return apiFetch("/items/stats/", { auth: false }); },
  getCategories(){ return apiFetch("/items/categories/", { auth: false }); },
  getMyItems(){ return apiFetch("/items/mine/"); },
  getMatches(id){ return apiFetch(`/items/${id}/matches/`, { auth: false }); },
  createItem(formData){ return apiFetch("/items/", { method: "POST", body: formData, isForm: true }); },

  // ---- claims ----
  listMyClaims(){ return apiFetch("/claims/"); },
  createClaim({ item, proof, claim_reason, identifying_information, contact }){
    return apiFetch("/claims/", { method: "POST", body: { item, proof, claim_reason, identifying_information, contact } });
  },
  getPendingClaims(){ return apiFetch("/claims/pending/"); },
  listAllClaimsForAdmin(){ return apiFetch("/claims/"); },
  updateClaimStatus(id, status){ return apiFetch(`/claims/${id}/`, { method: "PATCH", body: { status } }); },
  markClaimReturned(id){ return apiFetch(`/claims/${id}/mark-returned/`, { method: "POST" }); },
  listClaimedItems(){ return apiFetch("/items/?status=claimed"); },

  // Claims filed against items *I* reported — lets the finder weigh in before an admin decides.
  getClaimsOnMyItems(){ return apiFetch("/claims/on-my-items/"); },
  submitReporterFeedback(claimId, { reporter_response, reporter_note }){
    return apiFetch(`/claims/${claimId}/reporter-feedback/`, { method: "PATCH", body: { reporter_response, reporter_note } });
  },

  // Found-item claim handover (Workflow A extension): admin approves -> claimant accepts/declines -> claimant confirms receipt.
  acceptClaimHandover(id){ return apiFetch(`/claims/${id}/accept-handover/`, { method: "POST" }); },
  declineClaimHandover(id){ return apiFetch(`/claims/${id}/decline-handover/`, { method: "POST" }); },
  confirmClaimReceipt(id){ return apiFetch(`/claims/${id}/confirm-receipt/`, { method: "POST" }); },

  // ---- lost-item finder responses (Workflow B: "I Have This Item") ----
  createFinderResponse(formData){ return apiFetch("/lost-item-responses/", { method: "POST", body: formData, isForm: true }); },
  getMyFinderResponses(){ return apiFetch("/lost-item-responses/mine/"); },
  getFinderResponsesOnMyLostItems(){ return apiFetch("/lost-item-responses/on-my-lost-items/"); },
  getPendingFinderResponses(){ return apiFetch("/lost-item-responses/pending/"); },
  verifyFinderResponse(id, admin_note){ return apiFetch(`/lost-item-responses/${id}/verify/`, { method: "POST", body: { admin_note: admin_note || "" } }); },
  rejectFinderResponse(id, admin_note){ return apiFetch(`/lost-item-responses/${id}/reject/`, { method: "POST", body: { admin_note: admin_note || "" } }); },
  acceptHandover(id){ return apiFetch(`/lost-item-responses/${id}/accept-handover/`, { method: "POST" }); },
  declineHandover(id){ return apiFetch(`/lost-item-responses/${id}/decline-handover/`, { method: "POST" }); },
  confirmReceipt(id){ return apiFetch(`/lost-item-responses/${id}/confirm-receipt/`, { method: "POST" }); },

  // ---- notifications ----
  listNotifications(){ return apiFetch("/notifications/"); },
  getUnreadNotificationCount(){ return apiFetch("/notifications/unread_count/"); },
  markNotificationRead(id){ return apiFetch(`/notifications/${id}/`, { method: "PATCH", body: { is_read: true } }); },
  markAllNotificationsRead(){ return apiFetch("/notifications/mark-all-read/", { method: "POST" }); },
};
