import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const cfg = window.AD_FACEOFF_CONFIG || {};
const supabase = cfg.url && cfg.publishableKey ? createClient(cfg.url, cfg.publishableKey) : null;
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const state = { campaign: null, ads: {}, choice: null, startedAt: Date.now(), remaining: 18, timer: null, submitted: false };

function status(message, error) {
  const el = $("#app-status");
  el.textContent = message || "";
  el.className = "app-status" + (error ? " error" : "");
}

async function loadCampaign() {
  if (!supabase) { status("Supabase is not configured.", true); return; }
  const result = await supabase.from("ad_faceoff_campaigns").select("*").eq("slug", "summer-reset").eq("status", "active").single();
  if (result.error) { status("Could not load the campaign. Check the Supabase connection.", true); console.error(result.error); return; }
  const adsResult = await supabase.from("ad_faceoff_creatives").select("*").eq("campaign_id", result.data.id).order("side");
  if (adsResult.error || !adsResult.data || adsResult.data.length !== 2) { status("The campaign creative cards could not be loaded.", true); console.error(adsResult.error); return; }
  state.campaign = result.data;
  state.ads = Object.fromEntries(adsResult.data.map((ad) => [ad.side, ad]));
  $("#unlocked-title").textContent = result.data.content_title;
  $("#unlocked-copy").textContent = result.data.content_text;
  await refreshMetrics();
  subscribeMetrics();
}

function startTimer() {
  state.startedAt = Date.now();
  clearInterval(state.timer);
  const tick = () => {
    const elapsed = Math.min((Date.now() - state.startedAt) / 1000, 18);
    state.remaining = Math.max(0, Math.ceil(18 - elapsed));
    $("#timer-label").textContent = state.remaining ? String(state.remaining).padStart(2, "0") + " SECONDS" : "READY TO CHOOSE";
    $("#timer-progress").style.width = Math.min(elapsed / 18 * 100, 100) + "%";
    if (elapsed >= 18) {
      clearInterval(state.timer);
      $("#question-panel").classList.remove("locked");
      $("#question-lock").textContent = "PICK THE STORY THAT STAYS WITH YOU";
      $("#exposure-status").textContent = "Your choice is ready";
      $("#submit-response").disabled = !state.choice || !$("#reason-select").value;
    }
  };
  tick();
  state.timer = setInterval(tick, 120);
}

function choose(button) {
  if (state.remaining || state.submitted) return;
  state.choice = button.dataset.choice;
  $$(".choice-button").forEach((item) => item.classList.toggle("selected", item === button));
  $("#submit-response").disabled = !state.choice || !$("#reason-select").value;
  $("#submit-response").firstChild.textContent = "Share my preference and continue ";
}

async function refreshMetrics() {
  if (!supabase || !state.campaign) return;
  const result = await supabase.from("ad_faceoff_metrics").select("*").eq("campaign_id", state.campaign.id).single();
  if (!result.error && result.data) renderMetrics(result.data);
}

function renderMetrics(m) {
  const total = Number(m.responses_total || 0), a = Number(m.choice_a || 0), b = Number(m.choice_b || 0), n = Number(m.neither || 0);
  const pa = total ? Math.round(a / total * 100) : 0, pb = total ? Math.round(b / total * 100) : 0, pn = total ? Math.round(n / total * 100) : 0;
  $("#metric-total").textContent = total.toLocaleString();
  $("#metric-a").innerHTML = pa + '<span class="percent">%</span>';
  $("#metric-b").innerHTML = pb + '<span class="percent">%</span>';
  $("#metric-neither").innerHTML = pn + '<span class="percent">%</span>';
  $("#bar-a").style.width = pa + "%"; $("#bar-b").style.width = pb + "%";
  $("#bar-a-label").textContent = pa + "%"; $("#bar-b-label").textContent = pb + "%"; $("#bar-neither-label").textContent = pn + "%";
  $("#metric-time").textContent = total ? Number(m.avg_exposure_seconds || 0).toFixed(1) + " sec" : "—";
  const names = { visual: "Visual world", story: "Story or feeling", benefits: "Product benefits", brand: "Brand personality" };
  const vals = Object.keys(names).map((key) => [key, names[key], Number((m.reason_counts || {})[key] || 0)]);
  const max = Math.max(1, ...vals.map((item) => item[2]));
  $("#reason-count").textContent = total + (total === 1 ? " pick" : " picks");
  $("#reason-bars").innerHTML = vals.map((item) => '<div class="reason-row"><div class="reason-row-top"><span>' + item[1] + '</span><b>' + item[2] + '</b></div><div class="reason-track"><span style="width:' + Math.round(item[2] / max * 100) + '%"></span></div></div>').join("");
}

function subscribeMetrics() {
  supabase.channel("ad-faceoff-live-metrics")
    .on("postgres_changes", { event: "*", schema: "public", table: "ad_faceoff_metrics", filter: "campaign_id=eq." + state.campaign.id }, refreshMetrics)
    .subscribe();
}

async function submit(event) {
  event.preventDefault();
  const reason = $("#reason-select").value;
  if (!state.choice || !reason || state.remaining || state.submitted) return;
  if (!supabase || !state.campaign || !state.ads.A || !state.ads.B) { status("Campaign data is not available.", true); return; }
  const seconds = Math.min(120, Math.max(18, Math.round((Date.now() - state.startedAt) / 1000)));
  $("#submit-response").disabled = true;
  $("#submit-response").firstChild.textContent = "Saving your preference… ";
  const result = await supabase.from("ad_faceoff_responses").insert({
    campaign_id: state.campaign.id, creative_a_id: state.ads.A.id, creative_b_id: state.ads.B.id,
    choice: state.choice, reason_code: reason, exposure_seconds: seconds,
  });
  if (result.error) {
    console.error(result.error); status("Your answer could not be saved. Please try once more.", true);
    $("#submit-response").disabled = false; $("#submit-response").firstChild.textContent = "Share my preference and continue "; return;
  }
  state.submitted = true;
  $("#question-panel").classList.add("hidden");
  $("#content-unlocked").classList.remove("hidden");
  $("#exposure-status").textContent = "Comparison complete";
  status(""); refreshMetrics();
}

function switchView(name) {
  $$(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  $$(".view").forEach((view) => view.classList.toggle("active-view", view.id === name));
  if (name === "insights") refreshMetrics();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function reset() {
  state.choice = null; state.submitted = false; state.remaining = 18;
  $$(".choice-button").forEach((button) => button.classList.remove("selected"));
  $("#reason-select").value = "";
  $("#question-panel").classList.remove("hidden"); $("#question-panel").classList.add("locked");
  $("#content-unlocked").classList.add("hidden");
  $("#submit-response").disabled = true; $("#submit-response").firstChild.textContent = "Choose an ad to continue ";
  $("#exposure-status").textContent = "Take in both stories"; $("#question-lock").textContent = "THE CHOICE OPENS AFTER THE STORIES";
  startTimer(); window.scrollTo({ top: 0, behavior: "smooth" });
}

$$(".choice-button").forEach((button) => button.addEventListener("click", () => choose(button)));
$("#reason-select").addEventListener("change", () => { $("#submit-response").disabled = !state.choice || !$("#reason-select").value || state.remaining > 0; });
$("#response-form").addEventListener("submit", submit);
$("#reset-demo").addEventListener("click", reset);
$$(".nav-link").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
loadCampaign(); startTimer();
