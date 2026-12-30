// The posting's lists: what each heading opens and what each line under it says. The duties, the must-haves and the
// pluses of a posting are decided here, once, for every reader (electron/fit-scoring.ts, electron/posting-record.ts).
// A heading the app knows decides its list. A list under any other heading is read by its own lines (#829).
import {
  BENEFIT_ITEM, extractHeadedDuties, extractHeadedRequirements, fallbackDuties, headingMeaning, askedAnywhere, isGroupHeading, isHeadingLike,
  isParagraphs, isProse, isRequiredHeading, isSoftItem, means, NOT_A_REQUIREMENT, NOT_REQUIRED_HEADING, postingBody, RESPONSIBILITY_HEADING,
  sectionHeadingText, splitPreferred, splitSkillList, titleLine,
} from "./fit-scoring";
import { postingReading } from "../src/shared/posting-reading";
import type { PostingSectionKind } from "../src/shared/posting";

export const LEGAL = /\b(?:equal (?:employment )?opportunity|eeo|accommodations?|privacy|notice|disclaimer|(?:recruitment|recruiting|hiring|interview|application|selection) process|how to apply|ready to apply|fraud|e-verify|automated employment|pay transparency|applicant|(?:so )?bewirb dich|(?:deine |ihre )?bewerbung|kontakt|ansprechpartner(?:in)?|pour postuler|comment postuler|processus de recrutement|proceso de seleccion|como (?:aplicar|postular|inscribirse))\b/i;
const PREFERRED = /\b(?:preferred|nice[- ]to[- ]haves?|stand out|set you apart|bonus|pluses|desired|desirable|extra credit|not (?:strictly |necessarily )?required|(?:even better|great|nice|it helps) if|(?:additional|added|extra|other) (?:strengths|assets)|von vorteil|wunschenswert|idealerweise|idealement|idealmente|(?:les|vos|tes) (?:petits )?plus|atouts?|serait un plus|valorables?|se valorara|deseables?)\b/i;
const BENEFITS = /\b(?:benefits|perks|what we offer|we offer|you can expect|why (?:join|work)|what is in it for you|what you will get|the role offers|why you will love|we will (?:also )?(?:help|support)|wir bieten|bieten wir|unser angebot|(?:deine|ihre) (?:vorteile|benefits)|(?:nous|on) (?:(?:vous|te|t) )?(?:offrons|proposons|offre|propose)|avantages|pourquoi nous (?:rejoindre|choisir)|(?:que |te |lo que )*ofrecemos|beneficios|ventajas|se ofrece)\b/i;
const PAY_HEADING = /\b(?:compensation|salary|pay(?: range)?|total rewards|gehalt|vergutung|remuneration|salario|retribucion)\b/i;
const COMPANY = /^(?:about (?!the (?:role|job|position)|(?:this|your) (?:role|job|position)|you\b)|who we are(?! (?:looking|seeking|hiring|searching))|the company\b|our (?:mission|company|story|team)|company (?:overview|description)|uber (?:uns|das unternehmen)|unternehmensbeschreibung|description de (?:l'entreprise|la societe)|descripcion de la empresa|wer wir sind|das sind wir|das unternehmen|qui sommes[- ]nous|a propos(?! du (?:poste|role))|l'entreprise|notre entreprise|quienes somos|sobre nosotros|acerca de|la empresa)/i;
const ROLE = /\b(?:why (?:this|the) (?:role|position|job) (?:exists|matters)|stellenbeschreibung|descri(?:ption|pcion) (?:du|del) (?:poste|puesto|empleo)|about the (?:role|job|position|team)|about (?:this|your) (?:role|job|position)|the opportunity|role overview|position (?:overview|summary)|job (?:summary|description|overview)|overview|summary|the role|sobre el (?:puesto|rol)|sobre la (?:posicion|vacante)|uber (?:die stelle|die rolle|den job)|a propos du (?:poste|role)|le poste)\b|^description$/i;
/** A heading that names the team and the role ("About the team + role"): the role's own words are under it. */
const TEAM_AND_ROLE = /\b(?:role|position|job)\b/;

/** The kind of section a heading opens, read by meaning (`headingMeaning`: "You'll" and "You will" alike). */
export function sectionKind(raw: string): PostingSectionKind {
  const heading = headingMeaning(raw);
  if (LEGAL.test(heading)) return "legal";
  // "Salary range: $60,000 (bonus eligible)": the amount says it is the pay, whatever else it names.
  if (/[$£€]\s?\d/.test(raw) && PAY_HEADING.test(heading)) return "pay";
  if (PREFERRED.test(heading)) return "preferred";
  // "In this role, you can expect to": the verbs that finish the sentence are the work, never what is offered.
  if (/\byou (?:can|should) expect to(?: do)?$/.test(heading)) return "responsibilities";
  if (BENEFITS.test(heading)) return "benefits";
  if (PAY_HEADING.test(heading) && !/\bbenefits?\b/i.test(heading)) return "pay";
  if (/^about the team\b/.test(heading) && TEAM_AND_ROLE.test(heading)) return "role";
  if (COMPANY.test(heading)) return "company";
  if (isRequiredHeading(heading)) return "requirements";
  if (means(RESPONSIBILITY_HEADING, heading) && !ROLE.test(heading)) return "responsibilities";
  if (ROLE.test(heading)) return "role";
  return "other";
}

// ---- What one line says ------------------------------------------------------------------------------------
export type LineMeaning = "duty" | "ask" | "offer" | "process" | null;
type Language = "en" | "de" | "fr" | "es";

/** Lower case without accents, so "Qualités" and "für" are matched by plain patterns. */
const fold = (text: string) => text.replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘`´]/g, "'").toLowerCase();

const COMMON_WORDS: Record<Language, RegExp> = {
  en: /\b(?:the|and|to|of|with|for|you|our|is|are)\b/g,
  de: /\b(?:und|der|die|das|mit|fur|wir|du|sie|den|bei|ist|dein|unser)\b/g,
  fr: /\b(?:et|les|des|vous|nous|pour|une|dans|du|est|au|votre|sur)\b/g,
  es: /\b(?:y|los|las|para|con|una|del|el|que|por|nuestro|se|tu)\b/g,
};
/** The language most of the posting's small words belong to. */
export function languageOf(text: string): Language {
  const folded = fold(text);
  const count = (language: Language) => (folded.match(COMMON_WORDS[language]) ?? []).length;
  return (Object.keys(COMMON_WORDS) as Language[]).reduce((best, language) => count(language) > count(best) ? language : best, "en");
}

/** Verbs that start a line of work in any field: one word each, tested in its plain, -s and -ing form. */
const WORK_VERBS = new Set(("achieve act adhere administer advise advocate align analyze analyse answer apply approve arrange articulate assemble assess assist attend audit author automate balance bill book build calibrate call care champion check clean close coach collaborate collect communicate compile complete comply conduct configure consult contribute control convert cook coordinate counsel count create cultivate curate debug define delegate deliver demonstrate deploy design detect determine develop diagnose direct discover dispatch dispense document draft drive educate embed enable encourage enforce engage ensure enter escalate establish evaluate examine execute expand explain explore extend facilitate feed file follow forecast foster fulfil fulfill gather generate greet grow guide handle help hire host identify implement improve influence inform innovate inspect inspire install instruct integrate interact interpret interview investigate issue iterate keep launch lead learn leverage liaise lift listen load log maintain make manage map market measure meet mentor merchandise mitigate model monitor move navigate negotiate observe offer onboard operate optimize optimise order organize organise originate oversee own pack package participate partner perform pick place plan prepare present prevent prioritize prioritise process procure produce program promote propose prospect protect prototype provide publish purchase qualify raise receive recommend reconcile record recruit refine register remain repair replenish report represent request research resolve respond restock review run safeguard scale schedule scope screen secure select sell serve set shape share ship sign solve sort source spot stage stay stock streamline strengthen structure supervise supply support synthesize synthesise tackle take teach tend test track train transform translate transport treat triage troubleshoot turn uncover unload unpack update upload use utilize utilise validate verify visit warm welcome work write").split(" "));
function isWorkVerb(word: string): boolean {
  if (WORK_VERBS.has(word)) return true;
  const stems = word.endsWith("ies") ? [`${word.slice(0, -3)}y`] : word.endsWith("es") ? [word.slice(0, -1), word.slice(0, -2)] : word.endsWith("s") ? [word.slice(0, -1)]
    : word.endsWith("ing") ? [word.slice(0, -3), `${word.slice(0, -3)}e`, word.slice(0, -4)] : [];
  return stems.some((stem) => WORK_VERBS.has(stem));
}

/** How a line that asks something of the candidate starts. */
const ASK_START: Record<Language, RegExp> = {
  en: /^(?:an? (?:[\w'-]+ ){0,3}(?:ability|bachelor\w*|master\w*|degree|diploma|licen[cs]e|certificat\w+|understanding|knowledge|background|record|eye|grasp|command|passion|mindset|attitude|approach|desire|willingness|interest|commitment|experience|level|minimum|sense|portfolio|player|communicator|learner|person|driver)\b|(?:an?|the) (?:genuine|keen|strong|good|solid|deep|proven|valid|current|high|clear)\b|the (?:ability|discipline|judgment|willingness|capacity|drive)|at least|minimum|min\.? |must\b|should (?:have|be|possess)|need to (?:have|be)|required\b|proven|demonstrat(?:ed|able)|strong|excellent|outstanding|exceptional|solid|good|great|deep|sound|basic|advanced|extensive|significant|previous|prior|relevant|hands-on|working knowledge|in-depth|in depth|thorough|broad|high(?:ly)? |superior|effective|experienced?\b|expertise|expert\b|ability|able to|capab|knowledge|familiar|proficien|fluen|understanding|comfort|willing|track record|background|skill|competen|certifi|licen[cs]|(?:current|active|valid|unrestricted)\b|bachelor|master|ph\.?d|doctora|degree|diploma|high school|secondary school|graduate\b|ged\b|j\.?d\b|mba\b|b\.?s\.?c?\b|b\.?a\.?\b|m\.?s\.?c?\b|associate(?:'s|s)? degree|bilingual|native|eligib|authori[sz]ed|legally|passion|enthusias|curious|curiosity|adept|adaptab|clear and concise|attention to|detail[- ]|self-|be (?:able|comfortable|willing|at least)|have (?:a|an|experience|strong|excellent|good|previous|at least|\d)|(?:you(?:'re| are|'ve| have| can| know| possess| bring| hold| understand| graduated))\b|\d+\s*(?:\+|-|–|to)?\s*\d*\s*\+?\s*(?:years?|yrs|months)\b)/,
  de: /^(?:(?:du|sie) (?:hast|haben|bist|sind|bringst|bringen|verfug\w+|kannst|konnen|besitz\w+|sprichst|sprechen|kennst|kennen)\b|abgeschlossen\w*|erfolgreich|(?:erste |mehrjahrige |einschlagige |relevante )?(?:berufs)?erfahrung|gute|sehr gute|sicher|fundiert|kenntnisse|ausbildung|studium|freude|spass|teamfahig|zuverlassig|flexib|fuhrerschein|deutsch|englisch|mindestens|bereitschaft|motivation|eine? (?:abgeschlossene|ausbildung|gute)|hohe|strukturierte|selbststandige|ausgepragt)/,
  fr: /^(?:(?:vous|tu) (?:etes|es|avez|as|maitris\w+|possed\w+|dispos\w+|justifi\w+|parl\w+|aim\w+|sav\w+|sais|conna\w+)\b|titulaire|diplom|(?:une )?(?:premiere )?experience|formation|de formation|issue? d|bac\b|maitrise|(?:bonnes? )?connaissance|bonne|excellent|capacite|rigueur|rigoureu|autonom|sens d|(?:la )?maitrise|anglais|francais|permis|minimum|au moins|aisance|esprit)/,
  es: /^(?:experiencia|formacion|titulacion|titulo|grado|licenciatura|diplomatura|conocimientos?|dominio|capacidad|nivel|ingles|espanol|carnet|permiso|minimo|al menos|disponibilidad|eres|tienes|cuentas|buen|residencia|habilidad|manejo|persona|orientacion|vocacion|estudios|valoramos)/,
};
/** An ask named anywhere in the line, when it doesn't start with a work verb. */
const ASK_INSIDE: Record<Language, RegExp> = {
  en: /\byears?'? (?:of )?(?:[\w-]+ ){0,4}experience\b|\bdegree in\b|\bexperience (?:with|in|using|working)\b|\b(?:is|are) required\b|\brequired(?:\.?$| (?:from|for|by|at|prior|before|within|on)\b)|\babilit(?:y|ies) to\b|\bproficien\w+ (?:in|with)\b|\bknowledge of\b|\blicen[cs]ed\b|\blicen[cs]e\.?$|\bcertifi(?:ed|cation)\b|\bskills?\.?$/,
  de: /kenntnisse\b|\berfahrung(?:en)? (?:in|im|mit|als)\b|\bausbildung (?:als|zum|zur|im|in)\b|\bstudium\b|abschluss\b|\bfuhrerschein\b|berufserfahrung\b/,
  fr: /\bexperience (?:de|en|dans|d')|\bdiplome\b|\bmaitrise de|\bconnaissances? d/,
  es: /\bexperiencia (?:en|de|previa|minima)\b|\btitulacion\b|\bconocimientos? (?:en|de)\b/,
};
const FOREIGN_DUTY: Record<Exclude<Language, "en">, RegExp> = {
  de: /^(?:du|sie) \w+(?:st|t|en|ern|eln)\b|\b\w+st du\b|\b\w+en sie\b|^\w+ung(?:en)?,? (?:der|des|von|und|im|in|bei|unserer?|aller)\b|\b[a-z]+(?:en|ern|eln)\.?$/,
  fr: /^(?:vous|tu) (?:\w+ )?\w+(?:ez|es|s)\b|^(?:d'|de )?\w{3,}(?:er|ir|dre|tre|uire)\b|^(?:la |le |l')?(?:gestion|suivi|accueil|preparation|realisation|mise en|participation|organisation|animation|redaction|controle|elaboration|encadrement|pilotage|analyse|conseil|vente|entretien|prise en charge|coordination|reception)\b/,
  es: /^\w{2,}(?:ando|iendo|yendo)\b|^\w{2,}(?:ar|er|ir)(?:se|l[aeo]s?)?\b|^(?:la )?(?:gestion|atencion|elaboracion|preparacion|realizacion|seguimiento|control|coordinacion|apoyo|desarrollo|supervision|mantenimiento|analisis|organizacion|recepcion|venta|reposicion|limpieza)\b/,
};
const OFFER_LINE = /\b(?:insurance|401\(?k\)?|paid (?:time|holidays?|vacation|parental|leave|volunteer|sick)|pto|vacation|pension|(?:staff|employee|in-store|membership) discounts?|discounts?\b.*\b(?:products|membership)|stipend|perks?|wellness|well-?being|stock options?|parental leave|sick leave|competitive (?:salary|pay|compensation|starting)|career (?:growth|progression)|free (?:meals?|lunch|parking|coffee)|days off|reimbursement|retirement|tuition|urlaub\w*|gehalt|stundenlohn|altersvorsorge|weihnachtsgeld|personalrabatt|jobrad|jobticket|mutuelle|tickets? restaurant|rtt|conges|teletravail|interessement|seguro medico|vacaciones|retribucion|salario|descuentos|contrato indefinido)\b/;
/** A line about the hiring process or the employer's duties under the law: never the work, never an ask. */
export const PROCESS_LINE = /\b(?:(?:candidates|applicants) (?:with .{0,40} )?(?:may|can|must|should|will)(?: not| only)? (?:re-?apply|submit|apply)\b|(?:may not|cannot|can not) re-?apply\b|(?:attach|submit|send|include|upload)\b.{0,12}\b(?:your|an? (?:updated|current)|a resume|a cv)\b.{0,40}\b(?:cv|resume|application|portfolio|cover letter)|shortlisted (?:candidates|applicants)|(?:candidates|applicants) (?:are|will be) (?:contacted|invited|notified|asked|shortlisted)|invited? .{0,20}\bto (?:an? )?interview|offers? of employment (?:is|are|will)|medical questionnaire|equal opportunity|apply (?:now|today)\b|(?:consider|before) applying\b|best candidate experience|(?:your|our) recruiters?\b.{0,30}\bwill|regardless of (?:race|age|gender)|bewerbungsunterlagen|deine bewerbung|votre candidature|tu candidatura)/;

/** "The contractor shall…", "The post holder will…": work stated in the third person. What they will have or be is an ask. */
const THIRD_PERSON_DUTY = /^(?:(?:the|an?|this|our) )?(?:[\w-]+ ){0,2}(?:contractor|employee|incumbent|candidate|applicant|individual|person|post ?holder|jobholder)s? (?:shall|will|may)(?: also)? (?!(?:have|hold|possess|need|bring|know|understand|demonstrate|require|receive(?= (?:an?|the|paid|full|competitive|\d))|earn|be|not)\b)[a-z]+/;

/** What a line says about the job: work to do, something asked, something offered, the hiring process, or none of them. */
export function lineMeaning(line: string, language: Language = "en"): LineMeaning {
  const text = fold(line.replace(/[*_]/g, "")).replace(/^[^\p{L}\d]+/u, "").trim();
  if (!text) return null;
  if (PROCESS_LINE.test(text)) return "process";
  const label = /^[^:.]{2,60}:\s*(\S.{8,})$/.exec(text)?.[1];
  const read = (part: string): LineMeaning => {
    if (THIRD_PERSON_DUTY.test(part)) return "duty";
    if (/^(?:you (?:are|will be) )(?:accountable|responsible) for\b/.test(part)) return "duty";
    if (ASK_START[language].test(part) || (language !== "en" && ASK_START.en.test(part) && /^(?:\d|b\.?a|ph)/.test(part))) return "ask";
    if (language !== "en") return FOREIGN_DUTY[language].test(part) && !ASK_INSIDE[language].test(part) ? "duty" : ASK_INSIDE[language].test(part) ? "ask" : null;
    if (/^(?:(?:is|are|be|being) )?(?:accountable|responsible) for\b/.test(part)) return "duty";
    const words = part.replace(/^(?:you(?:'ll| will)?|will|to|and|also) (?:be )?(?!be )/, "").split(/[^a-z'-]+/).filter(Boolean);
    const verb = words.find((word) => !/ly$/.test(word)) ?? "";
    // "Sales experience", "Report writing skills": a noun that is also a verb, in a line that asks.
    if (isWorkVerb(verb) && !/^\w+ (?:experience|skills?|knowledge)\b/.test(part)) return "duty";
    return ASK_INSIDE.en.test(part) ? "ask" : null;
  };
  if (OFFER_LINE.test(text) && !ASK_START[language].test(text) && !ASK_INSIDE[language].test(text)) return "offer";
  return read(text) ?? (label ? read(label) : null);
}

// ---- The posting's lists -----------------------------------------------------------------------------------
type ListKind = "requirements" | "responsibilities" | "preferred";
type Block = { heading: string; kind: PostingSectionKind | "goals"; marked: boolean; bullets: string[]; plain: string[]; /** Both, in the posting's order. */ lines: string[] };

const BULLET = /^\s*(?:[-*•▪◦]|\d+[.)])\s+(.*)$/;
/** Facts a page prints among its lines ("Job ID: 383", "Date posted: 29/12/2026"): never a duty or an ask. */
const FACT_ITEM = /^(?:job|requisition|req|reference|posting) ?(?:id|number|no\.?|#)\s*:|^(?:date )?posted(?: on)?\s*:|^(?:source|company|employer|department|category)\s*:|^(?:work ?(?:setup|setting|place type|arrangement|model|location)|remote (?:type|policy)|(?:employment|job|contract) type|location|reports? to|salary|pay(?: rate| range)?|compensation|gehalt|standort|arbeitsort|einsatzort|vertragsart|lieu(?: de travail)?|salaire|type de contrat|ubicacion|ubicación|salario|tipo de contrato)\s*:\s*\S|^#[A-Za-z]/i;
const JUNK_HEADING = /^(?:share(?: this)? job|similar jobs|more jobs|other jobs|related jobs|jobs you may like|create a job alert|job alerts?|people also viewed|recommended jobs)$/;
/** Sections about the employer whose lines read like work ("Act with care", "Move fast") but never are. */
const NEVER_WORK = /^(?:why|we\b|(?:additional|other|further) information|informations? (?:complementaires?|supplementaires?)|zusatzliche informationen|informacion adicional|not\b|.*\bnot\b|our (?:values|culture|principles|benefits|commitment)|how we)\b|\b(?:values|principles|culture|success (?:looks|measures|metrics)|priorities)\b/;
/** Headings that promise something without naming benefits ("What you can expect"): their lines decide. */
const WEAK_OFFER = /\b(?:you can expect|the role offers)\b/;
/** "Job description" in the other languages: an introduction, then the list of the work. */
const JOB_DESCRIPTION = /^(?:stellenbeschreibung|description du poste|descripcion del (?:puesto|empleo))$/;
const NEVER_ASKED = /^(?:why|our|we)\b|\b(?:values|principles|culture|success (?:looks|measures|metrics)|priorities)\b|\bsuccess$|\bnot\b|^soft skills$/;
/** "In your first 90 days, you will have…": goals are work to do, not something the candidate must have. */
export const GOAL_HEADING = /\b(?:in|within|by|during|after|your)\b.{0,12}\bfirst (?:few |couple of )?(?:\d+|one|two|three|six|twelve|year|month|weeks?|days?|months?)\b|^(?:an?|one|two|three|six) (?:years?|months?) from now\b/;

const itemKey = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** "EDUCATION AND/OR EXPERIENCE": a title inside a list, not an ask ("SQL, AWS, GCP" is one). */
const CAPS_TITLE = /^(?=(?:.*[A-Z]{4,}){2})[A-Z][A-Z &\/()-]{7,60}$/;
const cleanItem = (line: string) => line.replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
const introLine = (item: string) => item.length < 80 && /:\s*$/.test(item);

function blocksOf(posting: string): Block[] {
  const lines = postingBody(postingReading(posting).body).split("\n").filter((line) => line.trim());
  const out: Block[] = [{ heading: "", kind: "role", marked: false, bullets: [], plain: [], lines: [] }];
  const add = (text: string) => { out.at(-1)!.plain.push(text); out.at(-1)!.lines.push(text); };
  let group: ListKind | null = null;
  const grouped = new Set<number>();
  const title = titleLine(lines);
  lines.forEach((line, index) => {
    if (index === title) return;
    const item = BULLET.exec(line)?.[1];
    if (item !== undefined) { if (cleanItem(item) && !FACT_ITEM.test(cleanItem(item))) { out.at(-1)!.bullets.push(cleanItem(item)); out.at(-1)!.lines.push(cleanItem(item)); } return; }
    const text = sectionHeadingText(line);
    if (!text || FACT_ITEM.test(cleanItem(line)) || /^#[A-Za-z]/.test(line.trim())) return;
    const marked = /^\s*(?:#|\*\*[^*]+\*\*:?\s*$)/.test(line) || /:\**\s*$/.test(line);
    // A whole clause ("Thanks to the work of our people, we are:") names a section only by what it asks or offers.
    const clause = text.split(/\s+/).length > 8;
    const named = sectionKind(text);
    const known = clause && named !== "requirements" && named !== "preferred" && named !== "benefits" && named !== "pay" && !/\byou will\b|\bresponsib|\bduties\b/.test(headingMeaning(text)) ? "other" : named;
    const opensList = BULLET.test(lines[index + 1] ?? "") && !/[.!?]$/.test(line.trim());
    // "Flexible leave with a minimum of 15 days" among the benefits: an offer, not the heading "Minimum…".
    if (!marked && !opensList && known === "requirements" && lineMeaning(text) === "offer") { add(cleanItem(line)); return; }
    // "Card required from one of these programs:": an ask with its details under it, not a heading.
    if (opensList && !/^\s*#/.test(line) && /\b(?:from|of|by) (?:one|any|either) of (?:the|these)\b/.test(headingMeaning(text))) { add(cleanItem(line)); return; }
    // "Two years at a front desk, veterinary preferred": a line of the list, not the heading "Preferred".
    if (!marked && !opensList && known === "preferred") { const { must, plus } = splitPreferred(text); if (must && plus) { add(cleanItem(line)); return; } }
    // "Current nursing licence", a line of the list and not its heading.
    if (known === "other" && !marked && !opensList && text.split(/\s+/).length > 2 && lineMeaning(text) === "ask") { add(cleanItem(line)); return; }
    const goals = GOAL_HEADING.test(headingMeaning(text));
    // A heading over a list may be a whole clause ("To join our community, you are/have:").
    if (!(isHeadingLike(line) || (/:\**\s*$/.test(line) && opensList && text.length <= 220 && lineMeaning(text) !== "ask")) || !(marked || known !== "other" || opensList)) { add(cleanItem(line)); return; }
    let kind: Block["kind"] = goals ? "goals" : JUNK_HEADING.test(headingMeaning(text)) ? "legal" : known;
    const last = out.at(-1)!;
    // "Bonus points", then "Work experience" and "Education": parts of the pluses.
    if (group === null && last.kind === "preferred" && !last.bullets.length && !last.plain.length) group = "preferred";
    if (group === "preferred" && BARE_PART.test(headingMeaning(text))) kind = "preferred";
    // Titled groups right under a list's heading take its kind ("Responsibilities", then "Onboarding").
    if (kind === "other" && (isGroupHeading(line) || /:\**\s*$/.test(line)) && !NEVER_WORK.test(headingMeaning(text))) {
      if (!group && last.heading && !last.bullets.length && !last.plain.length && isListKind(last.kind)) group = last.kind;
      // "Skills and expertise" after the groups of duties: its own lines say it is no group of them.
      if (group) { kind = group; grouped.add(out.length); }
    } else if (kind !== group) group = null;
    out.push({ heading: text, kind, marked, bullets: [], plain: [], lines: [] });
  });
  const language = languageOf(lines.join(" "));
  for (const index of grouped) {
    const read = listMeaning(listOf(out[index]!), language);
    if (read.share >= 0.75 && read.kind !== out[index]!.kind && (read.kind === "requirements" || read.kind === "responsibilities") && out[index]!.kind !== "preferred") for (const later of grouped) if (later >= index && out[later]!.kind === out[index]!.kind) out[later]!.kind = "other";
  }
  return out;
}
/** Parts any list of asks is split into; they say nothing about must or plus by themselves. */
const BARE_PART = /^(?:(?:work |professional )?experience|education|skills|knowledge|certifications?|licen[cs]es?|languages)$/;
const isListKind = (kind: Block["kind"]): kind is ListKind => kind === "requirements" || kind === "responsibilities" || kind === "preferred";

/** The lines that form a block's list: its bullets, else its short plain lines (a list copied without marks). */
function listOf(block: Block): string[] {
  if (block.bullets.length) return block.bullets;
  return block.plain.length && !isParagraphs(block.plain) && !isProse(block.plain) && block.plain.every((line) => line.length <= 260) ? block.plain : [];
}

/**
 * "First aid card required from one of these:" over the places that give it: the ask is the plain line, and what stands
 * under it is only its detail (set apart, so no other scan takes it for an ask).
 */
function withoutDetails(blocks: Block[], language: Language): Block[] {
  return blocks.flatMap((block) => {
    if (block.kind !== "requirements" || !block.bullets.length || !/:$/.test(block.plain.at(-1) ?? "") || block.bullets.some((line) => lineMeaning(line, language) !== null)) return [block];
    const asks = block.plain.filter((line) => line.length <= 260 && lineMeaning(line, language) === "ask");
    return asks.length ? [{ ...block, bullets: asks.map((line) => line.replace(/\s*:$/, "")), plain: [], lines: asks }, { ...block, heading: "", kind: "legal" as const, plain: [], lines: block.lines.filter((line) => !asks.includes(line)) }] : [block];
  });
}

/** "The contractor shall…" is work under any heading: those lines leave a list of asks or a heading that says nothing. */
function withoutWork(blocks: Block[]): Block[] {
  const works = (line: string) => THIRD_PERSON_DUTY.test(fold(line)) && !PROCESS_LINE.test(fold(line));
  return blocks.flatMap((block) => {
    const work = ["requirements", "preferred", "other", "role"].includes(block.kind) ? block.bullets.filter(works) : [];
    if (!work.length) return [block];
    const rest = block.bullets.filter((line) => !works(line));
    const duties: Block = { heading: rest.length ? "" : block.heading, kind: "responsibilities", marked: block.marked, bullets: work, plain: [], lines: work };
    return rest.length ? [{ ...block, bullets: rest, lines: block.lines.filter((line) => !work.includes(line)) }, duties] : [{ ...duties, plain: block.plain, lines: block.lines }];
  });
}

/** What most of a list's lines say, or null when they don't agree. */
function listMeaning(items: string[], language: Language): { kind: ListKind | "benefits" | "legal" | null; share: number } {
  const total = items.length;
  if (!total) return { kind: null, share: 0 };
  const count = (meaning: LineMeaning) => items.filter((item) => lineMeaning(item, language) === meaning).length;
  const [duty, ask, offer, process] = [count("duty"), count("ask"), count("offer"), count("process")];
  if (process * 2 >= total) return { kind: "legal", share: process / total };
  if (offer * 10 >= total * 3) return { kind: "benefits", share: offer / total };
  if (items.filter((item) => !splitPreferred(item).must).length * 2 > total) return { kind: "preferred", share: 1 };
  if (duty * 2 >= total && duty > ask) return { kind: "responsibilities", share: duty / total };
  if (ask * 2 >= total && ask > duty) return { kind: "requirements", share: ask / total };
  return { kind: null, share: 0 };
}
/** One line that can only be an ask: years, a degree, a licence. */
const HARD_ASK = /\b\d+\s*\+?\s*years?\b|\bdegree\b|\bdiploma\b|\blicen[cs]\w*\b|\bcertifi\w+\b|\binsurance\b/i;

export type PostingLists = {
  required: string[]; duties: string[]; preferred: string[];
  /** The kind the lines gave a section whose heading says none, by heading. */
  kinds: Map<string, PostingSectionKind>;
};

const memo = new Map<string, PostingLists>();

/** The posting's must-haves, duties and pluses, in its own order and words. Nothing is cut. */
export function postingLists(posting: string): PostingLists {
  const cached = memo.get(posting);
  if (cached) return cached;
  const lists = readLists(posting);
  if (memo.size >= 50) memo.delete(memo.keys().next().value!);
  memo.set(posting, lists);
  return lists;
}

function readLists(posting: string): PostingLists {
  const read = blocksOf(posting);
  const language = languageOf(read.flatMap((block) => [...block.bullets, ...block.plain]).join(" "));
  const blocks = withoutWork(withoutDetails(read, language));
  const kinds = new Map<string, PostingSectionKind>();
  const dutiesNamed = blocks.some((block) => block.kind === "responsibilities" && listOf(block).length > 0);
  blocks.forEach((block, index) => {
    if (block.kind === "benefits" && WEAK_OFFER.test(headingMeaning(block.heading)) && block.bullets.length > 1) {
      const said = listMeaning(block.bullets, language);
      if (said.kind === "responsibilities" && said.share >= 0.75 && !dutiesNamed) { block.kind = said.kind; kinds.set(block.heading, said.kind); }
    }
    if (block.kind === "goals" || block.kind === "legal" || block.kind === "benefits" || block.kind === "pay" || isListKind(block.kind)) return;
    const items = listOf(block);
    // Lines about the company ("About Northwind") are never the work; "Who we are" sometimes opens the team's own.
    if (block.kind === "company" && /^(?:about|(?:the )?company|our (?:mission|company|story)|uber|a propos|sobre|acerca)\b/.test(headingMeaning(block.heading))) return;
    // Plain lines under no heading, or under the company's own, are its text; only marked lists are read there.
    if (!items.length || (!block.bullets.length && block.kind !== "other")) return;
    const meaning = headingMeaning(block.heading);
    const read = listMeaning(items, language);
    const follows = isListKind(blocks[index - 1]?.kind ?? "other") ? blocks[index - 1]!.kind : null;
    let kind: ListKind | "benefits" | "legal" | null = null;
    if (read.kind === "responsibilities" && !NEVER_WORK.test(meaning) && ((!dutiesNamed && items.length >= 2) || (follows === "responsibilities" && block.kind === "other" && block.marked))) kind = read.kind;
    if (read.kind === "requirements" && !NEVER_ASKED.test(meaning) && block.heading && ((items.length >= 2 && read.share >= 0.6) || follows === "requirements" || items.every((item) => HARD_ASK.test(item)))) kind = follows === "preferred" && block.kind === "other" && !block.marked ? "preferred" : read.kind;
    if (read.kind === "preferred" && block.heading) kind = read.kind;
    // The list right under "The role" is the work, whatever its lines start with.
    if (!kind && read.kind !== "benefits" && read.kind !== "legal" && block.kind === "role" && !dutiesNamed && block.bullets.length > 1 && (/^(?:the|about the|your) (?:role|job|position)$/.test(meaning) || JOB_DESCRIPTION.test(meaning))) kind = "responsibilities";
    if (read.kind === "benefits" || read.kind === "legal") kind = read.kind;
    if (!kind) return;
    block.kind = kind;
    if (block.heading) kinds.set(block.heading, kind);
  });

  // Where each line stands, so every list keeps the posting's order and no line is in two of them.
  const place = new Map<string, { kind: Block["kind"]; at: number }>();
  let at = 0;
  for (const block of blocks) for (const line of block.lines) { const key = itemKey(line); at += 1; if (!place.has(key) || isListKind(block.kind)) place.set(key, { kind: block.kind, at }); }
  const placeOf = (item: string) => place.get(itemKey(item));
  const inOrder = (items: string[]) => {
    const unique = items.filter((item, index) => items.findIndex((other) => itemKey(other) === itemKey(item)) === index);
    const known = unique.map((item, index) => ({ item, index, at: placeOf(item)?.at }));
    // An item cut from a longer line has no place of its own: it stays behind the one before it.
    known.forEach((entry, index) => { entry.at ??= known[index - 1]?.at ?? 0; });
    return known.sort((left, right) => left.at! - right.at! || left.index - right.index).map((entry) => entry.item);
  };
  const from = (kind: Block["kind"]) => blocks.filter((block) => block.kind === kind).flatMap((block) => kind === "preferred" && !block.bullets.length ? block.plain : listOf(block));
  const elsewhere = (item: string, kind: ListKind) => { const found = placeOf(item)?.kind; return !!found && found !== kind && (found === "goals" || isListKind(found) || found === "legal" || found === "benefits"); };

  const headed = extractHeadedRequirements(posting);
  const listed = from("requirements").flatMap(splitSkillList);
  const besideWork = (item: string) => ["role", "company"].includes(placeOf(item)?.kind ?? "") && lineMeaning(item, language) === "duty";
  // A part of a longer line of work ("…; reviewing case materials; …") is work too.
  const partOfWork = (item: string) => { const key = itemKey(item); return !place.has(key) && key.length >= 12 && blocks.some((block) => block.kind === "responsibilities" && block.lines.some((line) => itemKey(line).includes(key))); };
  const asked = [...headed.filter((item) => !elsewhere(item, "requirements") && !partOfWork(item) && !besideWork(item)), ...listed.filter((item) => !headed.some((whole) => whole.length > item.length && itemKey(whole).includes(itemKey(item))))];
  if (!asked.length) asked.push(...askedAnywhere(posting).filter((item) => !["goals", "legal", "benefits"].includes(placeOf(item)?.kind ?? "")));
  const pluses: string[] = [];
  const required = inOrder(asked).filter((item) => !NOT_A_REQUIREMENT.test(item) && !BENEFIT_ITEM.test(item) && !FACT_ITEM.test(item) && !introLine(item) && !CAPS_TITLE.test(item) && !BARE_PART.test(headingMeaning(item)) && !/^[^.;]{0,70}https?:\/\/\S+$/.test(item) && !(lineMeaning(item, language) === "process" && !ASK_START[language].test(fold(item))) && !/^(?:what|how|why) we\b/i.test(item)).flatMap((item) => {
    const { must, plus } = splitPreferred(item);
    if (plus) pluses.push(plus);
    return must && !isSoftItem(must) && !NOT_A_REQUIREMENT.test(must) ? [must.replace(/[\s;,]+AND$/, "")] : [];
  });

  const named = extractHeadedDuties(posting).filter((item) => !elsewhere(item, "responsibilities") && placeOf(item)?.kind !== "company");
  const duties = inOrder([...named, ...from("responsibilities")]);
  if (!duties.length) duties.push(...fallbackDuties(posting).filter((item) => !elsewhere(item, "responsibilities") && placeOf(item)?.kind !== "company"));
  duties.push(...from("goals"));

  return {
    required: [...new Set(required)],
    duties: [...new Set(duties)].filter((item) => !FACT_ITEM.test(item) && !introLine(item) && lineMeaning(item, language) !== "process"),
    preferred: [...new Set([...from("preferred").filter((item) => !introLine(item)), ...pluses])],
    kinds,
  };
}
