// First-run setup: one question per screen, big tap targets, a live preview of where the pace gets you,
// and a plan reveal at the end. Answers are kept as you go, so a reload picks up where you left off.
import { html, useState, useEffect, useRef } from '../preact.js';
import { S, saveProfile, saveSettings, setWeight } from '../store.js';
import { formulaTdee, computeTargets, paceOf, ACTIVITY, PACES } from '../goals.js';
import { draftFromProfile, heightCm, switchUnits, goalProblem, MIN_AGE } from './profile-form.js';
import { once, Ring, RollNumber } from './common.js';
import { Icon } from './icons.js';
import { fmtInt, num, todayKey, addDays, parseKey, round, toDisplayWeight, fromDisplayWeight, wUnit, KCAL_PER_KG } from '../util.js';

const DRAFT = 'tally.onboarding';
const loadDraft = () => {
  try { return JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch { return null; }
};

const STEPS = ['welcome', 'basics', 'body', 'lifts', 'activity', 'goal', 'plan'];

function Choice({ on, onClick, icon, title, sub }) {
  return html`<button type="button" class=${'ob-choice' + (on ? ' on' : '')} onClick=${onClick} aria-pressed=${on}>
    ${icon && html`<span class="ob-choice-ico"><${Icon} n=${icon} size=${22} /></span>`}
    <span class="ob-choice-text"><b>${title}</b>${sub && html`<small>${sub}</small>`}</span>
    <span class="ob-check">${on && html`<${Icon} n="check" size=${16} />`}</span>
  </button>`;
}

function BigInput({ value, onInput, suffix, placeholder, autoFocus, onEnter, label, two, name }) {
  const ref = useRef(null);
  useEffect(() => { if (autoFocus) setTimeout(() => ref.current?.focus(), 250); }, []);
  return html`<input ref=${ref} class=${'num' + (two ? ' two' : '')} name=${name} inputmode="decimal" value=${value} placeholder=${placeholder} onInput=${e => onInput(e.currentTarget.value)}
      aria-label=${label} enterkeyhint=${onEnter ? 'done' : 'next'} onKeyDown=${e => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />
    <span aria-hidden="true">${suffix}</span>`;
}

export function Onboarding() {
  const saved = loadDraft();
  const [step, setStepS] = useState(saved?.step || 0);
  const [err, setErr] = useState('');
  const setStep = v => { setErr(''); setStepS(v); };
  const [d, setD] = useState(saved?.d || draftFromProfile(null, S.settings.units, null));
  useEffect(() => {
    try { localStorage.setItem(DRAFT, JSON.stringify({ step, d })); } catch {}
  }, [step, d]);

  const set = patch => { setErr(''); setD(x => ({ ...x, ...patch })); };
  const u = wUnit(d.units);
  const weightKg = fromDisplayWeight(num(d.weight) || 0, d.units);
  const goalKg = fromDisplayWeight(num(d.goal) || 0, d.units);
  const age = num(d.age);
  const cm = heightCm(d);

  // What each screen needs before Continue works.
  const problems = {
    basics: !d.sex && 'Choose one so the starting estimate is right',
    body: !(age > 0 && age <= 100) ? 'Enter your age'
      : age < MIN_AGE ? 'Tally sets weight-loss targets, so it’s for adults 18 and over'
      : !(cm >= 120 && cm <= 230) ? 'Enter your height'
      : !(weightKg >= 35 && weightKg <= 350) ? 'Enter your current weight' : null,
    lifts: d.lifts == null && 'Choose one',
    activity: !d.activity && 'Pick the closest one',
    goal: goalKg > weightKg + 0.1 ? 'Tally is built for losing fat: pick a goal at or below your current weight'
      : goalProblem(goalKg, cm, weightKg, d.units),
  };
  // A saved draft opens at the first question that still needs an answer.
  const need = STEPS.findIndex((s, i) => i < step && problems[s]);
  const name = STEPS[Math.min(need < 0 ? step : need, STEPS.length - 1)];
  const next = () => {
    if (problems[name]) return setErr(problems[name]);
    setStep(Math.min(STEPS.length - 1, STEPS.indexOf(name) + 1));
  };
  const back = () => setStep(Math.max(0, STEPS.indexOf(name) - 1));

  const profile = {
    sex: d.sex, birthYear: new Date().getFullYear() - (age || 30), heightCm: cm || 170,
    goalWeightKg: goalKg, pace: d.pace, activity: d.activity, lifts: d.lifts !== false,
  };
  const tdee = weightKg && d.activity ? Math.round(formulaTdee(profile, weightKg) / 10) * 10 : 0;
  const targets = tdee ? computeTargets(profile, tdee, weightKg) : null;
  const etaFor = paceId => {
    const pct = PACES.find(p => p.id === paceId)?.pct || 0.75;
    const perWeek = (weightKg * pct) / 100;
    const toGo = weightKg - goalKg;
    return perWeek > 0 && toGo > 0.2 ? addDays(todayKey(), Math.ceil((toGo / perWeek) * 7)) : null;
  };
  const fmtDate = k => parseKey(k).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

  async function finish() {
    await saveSettings({ units: d.units });
    await setWeight(todayKey(), weightKg);
    await saveProfile({
      ...profile, startWeightKg: weightKg, startDate: todayKey(),
      tdee, tdeeSource: 'formula', targets, manualTargets: false,
    });
    try { localStorage.removeItem(DRAFT); } catch {}
  }

  if (name === 'welcome') {
    return html`<div class="ob ob-welcome">
      <img class="ob-logo" src="icons/icon.svg" width="84" height="84" alt="" />
      <h1>Tally</h1>
      <p class="ob-lead">Scan it, log it, and lose fat without losing muscle.</p>
      <div class="ob-features">
        <div><span><${Icon} n="scan" size=${24} /></span><b>Log in seconds</b><small>Scan it, search it, or just say it</small></div>
        <div><span><${Icon} n="target" size=${24} /></span><b>Targets that learn</b><small>Tuned weekly to your real results</small></div>
        <div><span><${Icon} n="lock" size=${24} /></span><b>Private</b><small>No account. It all stays on this phone</small></div>
      </div>
      <button class="btn primary block big" onClick=${() => setStep(1)}>Get started</button>
      <p class="ob-foot">About a minute. Nothing to sign up for.</p>
    </div>`;
  }

  const total = STEPS.length - 2;
  const head = html`<header class="ob-head">
    <button class="icon-btn" onClick=${back} aria-label="Back"><${Icon} n="left" /></button>
    <div class="ob-progress" role="progressbar" aria-valuemin="1" aria-valuemax=${total + 1} aria-valuenow=${STEPS.indexOf(name)}>
      <span style=${{ width: `${(STEPS.indexOf(name) / (total + 1)) * 100}%` }}></span></div>
    <span class="icon-spacer"></span>
  </header>`;
  const cta = (label = 'Continue') => html`<div class="ob-cta">${err && html`<p class="ob-err" role="alert">${err}</p>`}<button class="btn primary block big" onClick=${next}>${label}</button></div>`;
  const page = (title, sub, body, label) => html`<div class="ob" key=${name}>
    ${head}
    <div class="ob-body"><h1>${title}</h1>${sub && html`<p class="ob-sub">${sub}</p>`}${body}</div>
    ${cta(label)}
  </div>`;

  if (name === 'basics') {
    return page('A little about you', 'Used only to estimate your starting burn. Tally then tunes it to your real results.', html`
      <div class="ob-seg">
        ${['imperial', 'metric'].map(v => html`<button class=${d.units === v ? 'on' : ''} onClick=${() => setD(switchUnits(d, v))}>${v === 'imperial' ? 'lb · ft' : 'kg · cm'}</button>`)}
      </div>
      <div class="ob-choices">
        <${Choice} on=${d.sex === 'male'} onClick=${() => set({ sex: 'male' })} title="Male" />
        <${Choice} on=${d.sex === 'female'} onClick=${() => set({ sex: 'female' })} title="Female" />
      </div>`);
  }
  if (name === 'body') {
    return page('Age, height and weight', 'Today’s weight is fine, whatever the time. Tally watches the trend, not single days.', html`<div class="ob-fields">
      <div class="ob-big"><em>Age</em><${BigInput} label="Age in years" value=${d.age} onInput=${v => set({ age: v })} suffix="years" placeholder="30" autoFocus=${!d.age} /></div>
      <div class="ob-big"><em>Height</em>${d.units === 'imperial'
        ? html`<${BigInput} two label="Height, feet" value=${d.ft} onInput=${v => set({ ft: v })} suffix="ft" placeholder="5" /><${BigInput} two label="Height, inches" value=${d.inch} onInput=${v => set({ inch: v })} suffix="in" placeholder="10" />`
        : html`<${BigInput} label="Height in centimeters" value=${d.cm} onInput=${v => set({ cm: v })} suffix="cm" placeholder="178" />`}</div>
      <div class="ob-big"><em>Weight</em><${BigInput} label=${`Weight in ${u}`} value=${d.weight} onInput=${v => set({ weight: v })} suffix=${u} placeholder=${d.units === 'imperial' ? '185' : '84'} onEnter=${next} /></div>
    </div>`);
  }
  if (name === 'lifts') {
    return page('Do you lift weights?', 'Strength training changes your protein target.', html`<div class="ob-choices">
      <${Choice} on=${d.lifts === true} onClick=${() => set({ lifts: true })} icon="barbell" title="Yes, I lift"
        sub=${`Higher protein (${d.units === 'imperial' ? 'about 0.9 g per lb' : '2 g per kg'} of goal weight) to keep muscle while you lose fat`} />
      <${Choice} on=${d.lifts === false} onClick=${() => set({ lifts: false })} icon="heart" title="Not right now"
        sub="Protein still set to protect muscle. You can change this later" />
    </div>`);
  }
  if (name === 'activity') {
    return page('How active is a normal week?', 'Count your job and workouts. If you’re unsure, pick the lower one: the weekly check-in corrects it.', html`<div class="ob-choices">
      ${ACTIVITY.map((a, i) => html`<${Choice} on=${d.activity === a.id} onClick=${() => set({ activity: a.id })} icon=${['home', 'sun', 'flame', 'bolt'][i]} title=${a.label} sub=${a.sub} />`)}
    </div>`);
  }
  if (name === 'goal') {
    const eta = goalKg > 0 ? etaFor(d.pace) : null;
    return page('Where are you headed?', 'A first milestone is fine. You can change it any time.', html`
      <label class="ob-big"><${BigInput} label=${`Goal weight in ${u}`} value=${d.goal} onInput=${v => set({ goal: v })} suffix=${`${u} goal`} placeholder=${d.units === 'imperial' ? '170' : '77'} /></label>
      <div class="ob-choices">
        ${PACES.map(p => html`<${Choice} on=${d.pace === p.id} onClick=${() => set({ pace: p.id })} title=${p.label}
          sub=${`${round(toDisplayWeight((weightKg * p.pct) / 100, d.units), 1)} ${u} a week · ${p.sub}`} />`)}
      </div>
      <p class="ob-eta">${eta ? html`At this pace you’d reach <b>${round(toDisplayWeight(goalKg, d.units), 1)} ${u}</b> around <b>${fmtDate(eta)}</b>.` : ' '}</p>`, 'See my plan');
  }

  // Plan reveal.
  const deficit = tdee - targets.kcal;
  const perWeek = (deficit * 7) / KCAL_PER_KG;
  const eta = etaFor(d.pace);
  return html`<div class="ob ob-plan" key="plan">
    ${head}
    <div class="ob-body">
      <h1>Your plan</h1>
      <div class="ob-hero">
        <${Ring} value=${targets.kcal} max=${targets.kcal} size=${190} />
        <div class="ob-hero-num"><b class="num"><${RollNumber} value=${targets.kcal} duration=${900} /></b><span>kcal a day</span></div>
      </div>
      <div class="ob-macros">
        <div class="protein"><b class="num">${targets.protein} g</b><span>protein</span></div>
        <div class="carbs"><b class="num">${targets.carbs} g</b><span>carbs</span></div>
        <div class="fat"><b class="num">${targets.fat} g</b><span>fat</span></div>
      </div>
      <ul class="ob-points">
        <li><${Icon} n="flame" size=${20} /><span>Estimated burn <b>${fmtInt(tdee)} kcal</b>${deficit > 0 ? html`, so about <b>${round(toDisplayWeight(perWeek, d.units), 1)} ${u} a week</b>` : ', a maintenance target'}.</span></li>
        <li><${Icon} n="barbell" size=${20} /><span>${profile.lifts ? 'Protein is set high because you lift. It’s the number to hit first.' : 'Protein is set to protect muscle while you lose fat.'}</span></li>
        <li><${Icon} n="refresh" size=${20} /><span>Each week Tally compares what you ate with your weight trend and fine-tunes your calories.</span></li>
        ${eta && html`<li><${Icon} n="calendar" size=${20} /><span>Goal of ${round(toDisplayWeight(goalKg, d.units), 1)} ${u} around <b>${fmtDate(eta)}</b>.</span></li>`}
      </ul>
      ${targets.floored && html`<p class="note warn">Calories are held at a safe minimum, so progress will be a little slower than the ${paceOf(profile).label.toLowerCase()} pace.</p>`}
    </div>
    <div class="ob-cta"><button class="btn primary block big" onClick=${() => once(finish)}>Start tracking</button></div>
  </div>`;
}
