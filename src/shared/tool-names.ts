// Names of tools, one owner (#733): which names a posting's reading marked are surely tools or skills (the rows of Jobs),
// and which tools a text names (the questions of a job page, electron/tool-answers.ts).
import { capabilitiesIn } from "./capabilities";

/** Kinds of work whose names are tools or skills. A capitalized word outside them may be a place or the start of a sentence. */
const TOOL_KINDS = new Set(["integrations-apis", "automation-scripting", "data-analysis", "dashboards-bi", "data-engineering", "ai-llm", "ai-agents", "prompt-rag", "software-engineering", "backend-services", "frontend-web", "cloud-devops", "databases", "version-control", "testing-qa", "design-ux"]);
const PLAIN_WORD = /^(?:agents?|apis?|analy\w*|automat\w*|benchmarks?|cloud|coding|containers?|databases?|debug\w*|infrastructure|ingestion|integrations?|metrics|programming|prompts?|prototyp\w*|quer(?:y|ies)|reporting|repositor\w*|rest|retrieval|schemas?|scripts?|scripting|servers?|services?|tests?|testing|usability|visual\w*|warehous\w*)$/i;
/** Tools and skills by name that those kinds of work don't list, in any field. */
const TOOL_NAMES = new Set("Angular Ansible AutoCAD CAD CRM Databricks Datadog Elasticsearch ERP Figma GAAP GCP Grafana HubSpot Illustrator InDesign Jenkins Jira Linux Marketo MATLAB NetSuite Oracle Photoshop Quickbooks Rails Redshift Revit Rust Salesforce SAP Scala SEO ServiceNow Snowflake SolidWorks Splunk SSIS Stata Terraform Unix VBA Vue Windows Workday Zendesk".split(" "));
/** Whether a name the posting reader marked is surely a tool or skill; the reader also marks other capitalized words. */
export const surelyNamed = (name: string) => /^[A-Za-z][A-Za-z.+#]*$/.test(name) && name !== "PhD" && (TOOL_NAMES.has(name) || /[a-z][A-Z]/.test(name) || (name === "REST" || !PLAIN_WORD.test(name)) && capabilitiesIn(name).some((kind) => TOOL_KINDS.has(kind)));

// ---- Tools the app may ask about (#733) ----
// "Have you used it?" is asked only about a name on this list. A guess from its shape (SaaS, FedEx, VoIP) was no tool in
// 12 of 57 names on 30 made-up postings (tests/tool-postings.ts), so a tool that isn't here is not asked about.

type Tool = {
  /** Every spelling, the one shown first. */
  names: string[];
  /** Its name is also an ordinary word or a person's name, so it counts only with its capital, as a name of its own. */
  word?: true;
  /** What the sentence has to say, or may not say, for the name to mean the tool. */
  when?: RegExp;
  not?: RegExp;
};
const CODE = /\b(?:Python|Java|JavaScript|TypeScript|Rust|Ruby|C\+\+|C#|SQL|SAS|SPSS|Kubernetes|AWS|Kotlin|iOS|programming|backend|statistic\w*|software|code|coding|languages?)\b/i;
const tools = (list: string, extra: Omit<Tool, "names"> = {}): Tool[] => list.split(",").map((entry) => ({ names: entry.trim().split("|"), ...extra }));
const TOOLS: Tool[] = [
  // Health care
  ...tools("Pyxis, Omnicell, PointClickCare|Point Click Care, eClinicalWorks|eCW, athenahealth|athenaOne, MEDITECH, Allscripts, NextGen Healthcare|NextGen EHR, Kareo, HealthStream, Dentrix, Eaglesoft, Practice Fusion, MatrixCare, WellSky, Axxess"),
  ...tools("Epic|EpicCare", { word: true, when: /\b(?:chart\w*|EHR|EMR|records?|document\w*|patients?|clinic\w*|nurs\w+|hospital|go-live|orders?|health\w*)\b/i }),
  ...tools("Cerner|PowerChart|Cerner PowerChart"),
  // Sales, marketing and service
  ...tools("Salesforce|SFDC, HubSpot, ZoomInfo, Sales Navigator|LinkedIn Sales Navigator|LinkedIn Sales Nav|Sales Nav, SalesLoft, Apollo.io, Outreach.io, Zendesk, Freshdesk, Pipedrive, Zoho|Zoho CRM, Marketo, Pardot, Mailchimp, Klaviyo, Hootsuite, Shopify, WordPress, Google Analytics|GA4, Google Ads, Veeva|Veeva CRM, RepTrax, VendorMate, Clari, Gainsight"),
  ...tools("Gong, Intercom", { word: true }),
  // Warehouse, shipping and making things
  ...tools("ShipStation, WorldShip|UPS WorldShip, Blue Yonder|JDA WMS, Manhattan WMS|Manhattan Associates, Fishbowl Inventory, SAP|SAP S/4HANA|SAP ERP, AutoCAD|Auto CAD, SolidWorks|Solid Works, Revit, SketchUp, Mastercam, Fusion 360, Procore, Bluebeam, UKG, Samsara"),
  ...tools("RF scanner|RF gun|radio frequency scanner, pallet jack, reach truck, cherry picker"),
  ...tools("Kronos", { word: true }),
  // Accounting and office
  ...tools("QuickBooks|Quick Books|QBO, NetSuite|Net Suite, Sage Intacct, Sage 50, Sage 100, Xero, FreshBooks, Yardi, BlackLine, Bill.com, CaseWare, TeamMate, ADP|ADP Workforce Now, Paychex, Paycom, Hyperion, Google Sheets|GSheets, PowerPoint|Microsoft PowerPoint, SharePoint, Microsoft Access|MS Access, Airtable, Smartsheet, DocuSign, UltiPro, BambooHR"),
  ...tools("Excel|Microsoft Excel|MS Excel, Workday, Oracle, Slack, Asana, Trello, Sage, Gusto, Concur|SAP Concur", { word: true }),
  ...tools("Notion", { word: true, not: /\bnotion that\b/i }),
  // Teaching
  ...tools("Google Classroom, ClassDojo|Class Dojo, PowerSchool, Schoology, Blackboard Learn, Moodle, Desmos, Kahoot, Nearpod, i-Ready|iReady, Infinite Campus, SEIS, Proloquo2Go, Brightwheel, Camtasia, Articulate Storyline|Storyline 360|Articulate 360, Canva"),
  ...tools("Seesaw", { word: true, not: /\b(?:play(?:ground|time)?|swings?|recess)\b/i }),
  ...tools("Canvas", { word: true, not: /\bcanvas(?:s?ing|ser)|\bpaint/i }),
  // Design and media
  ...tools("Figma, Photoshop|Adobe Photoshop, Adobe Illustrator, InDesign|Adobe InDesign, Premiere Pro|PPro, After Effects, Final Cut Pro|FCPX, Lightroom, Webflow"),
  // Data and research
  ...tools("Tableau, Power BI|PowerBI|Microsoft Power BI, Looker, Snowflake, Databricks, BigQuery, Redshift, Alteryx, SPSS, Stata, MATLAB, dbt, PySpark|Apache Spark, Kafka|Apache Kafka, Hadoop, VBA, Qualtrics, Python, NumPy, PyTorch, TensorFlow, Jupyter"),
  ...tools("SQL", { not: /\b(?:MQLs?|SQLs|leads?|targets?|quotas?|meetings?|BANT)\b/i }),
  ...tools("R, SAS", { word: true, when: CODE }),
  ...tools("Airflow|Apache Airflow", { word: true }),
  // Software and IT
  ...tools("JavaScript, TypeScript, C++, C#|CSharp, PHP, Kotlin, Golang, Ruby on Rails, Django, Next.js|NextJS, Node.js|NodeJS|Node JS, Vue.js|VueJS|Vue, AngularJS|Angular, GraphQL, PostgreSQL|Postgres|PSQL, MySQL, MongoDB|Mongo DB|Mongo, Redis, Elasticsearch, Docker, Kubernetes|K8s, Terraform, Jenkins, GitHub|Git Hub, GitLab, AWS|Amazon Web Services, GCP|Google Cloud|Google Cloud Platform, ServiceNow|Service Now, Jira, Splunk, Datadog, Grafana, PowerShell, Active Directory, Jamf, Playwright, FreeRTOS, Altium, Linux, HTML, CSS"),
  ...tools("React|ReactJS|React.js, Azure|Microsoft Azure, Git, Jest, Cypress, Confluence, Ansible, Selenium", { word: true }),
  ...tools("Java", { word: true, not: /\b(?:tea|coffee|caf[eé])\b/i }),
  ...tools("Go, Swift, Rust, Ruby, Scala", { word: true, when: CODE }),
];

const spelled = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s-]+/g, "[\\s-]+");
// The longest spelling first. "quickbooks" is QuickBooks, but "excel at" is not Excel and a "teammate" is no TeamMate: only
// a name with a capital inside, or one written small here, is found in any case.
const anyCase = (name: string) => name !== "TeamMate" && (/[a-z]{2}[A-Z]/.test(name) || /^(?:RF |[a-z]+ )/.test(name));
const finderOf = (names: string[], flags: string) => names.length ? new RegExp(`(?<![A-Za-z0-9.+#@/-])(?:${[...names].sort((a, b) => b.length - a.length).map(spelled).join("|")})(?:(?<= (?:scanner|truck|jack|picker|gun))s)?(?![A-Za-z0-9+#@-])(?!\\.[a-z])`, flags) : null;
const finders = TOOLS.map((tool) => ({ tool, find: [finderOf(tool.names.filter((name) => !anyCase(name)), "g"), finderOf(tool.names.filter(anyCase), "gi")].filter((one) => one !== null) }));
/** Words that may stand with a capital before a name that is also a word: they start the line or name its maker. */
const BEFORE = /^(?:Using|Uses?|Used|Know(?:s|ledge)?|With|In|On|Microsoft|Apache|Google|Adobe|Experience|Advanced|Basic|Intermediate|Proficien\w+|Familiar\w*|Strong|Both|And|Or|Runs?|Writes?|Builds?|Schedules?)$/;
/** Capitals that may follow it: what kind of software it is. */
const AFTER = /^(?:EHR|EMR|CRM|ERP|WMS|LMS|HCM|HRIS|SQL|API|DB|Database|Cloud|Financials|Payroll|Recruiting|Studio|Native|Router|Hooks)\b/;
function standsAlone(text: string, at: number, end: number): boolean {
  const before = /([A-Za-z][\w'’]*) $/.exec(text.slice(0, at))?.[1];
  const after = /^ ([A-Z][\w'’]*)/.exec(text.slice(end))?.[1];
  const starts = !text.slice(0, at).trim() || /[.!?:•]\s*$/.test(text.slice(0, at));
  return (!before || !/^[A-Z]/.test(before) || BEFORE.test(before)) && (!after || AFTER.test(after)) && !(starts && /^ [a-z]/.test(text.slice(end)));
}

/**
 * Short forms people write for a tool that also mean something else (PCC is also patient-centered care). One of them in a
 * person's files makes the app unsure: no question, and no proof that they used the tool. A posting's names it nowhere.
 */
const UNSURE: Record<string, string[]> = {
  PointClickCare: ["PCC"], eClinicalWorks: ["ECW"], athenahealth: ["Athena"], "NextGen Healthcare": ["NextGen"], WordPress: ["WP"], QuickBooks: ["QB"],
  "Power BI": ["PBI"], PowerPoint: ["PPT"], BigQuery: ["BQ"], Photoshop: ["PS"], "After Effects": ["AE"], "Final Cut Pro": ["FCP"], "RF scanner": ["RF"],
  JavaScript: ["JS"], TypeScript: ["TS"], "C++": ["CPP"], "Ruby on Rails": ["RoR", "Rails"], "Node.js": ["Node"], "Active Directory": ["AD"],
  ServiceNow: ["SNOW", "SNow"], TensorFlow: ["TF"], Terraform: ["TF"], "Infinite Campus": ["IC"], "Articulate Storyline": ["Storyline"],
};

/** A line about the competition names what others sell, not what the job uses. */
const RIVALS = /\b(?:(?:sell|sells|selling|sold|win|wins|compet\w+) against|competitors?)\b/i;

/** The tools a text names, each by its first spelling, in the order they stand. */
export function toolsIn(text: string): string[] {
  if (RIVALS.test(text)) return [];
  const found: Array<{ name: string; at: number; end: number }> = [];
  for (const { tool, find } of finders) {
    if (tool.not?.test(text)) continue;
    for (const match of find.flatMap((one) => [...text.matchAll(one)])) {
      const [at, end] = [match.index, match.index + match[0].length];
      if (tool.when && !tool.when.test(`${text.slice(0, at)} ${text.slice(end)}`) || tool.word && !standsAlone(text, at, end)) continue;
      found.push({ name: tool.names[0]!, at, end });
    }
  }
  // SAP inside "SAP Concur" is not SAP.
  const whole = found.filter((one) => !found.some((other) => other !== one && other.at <= one.at && other.end >= one.end && other.end - other.at > one.end - one.at));
  return [...new Set(whole.sort((a, b) => a.at - b.at).map(({ name }) => name))];
}
/** Every spelling of a tool the app knows by this name; the name itself for any other. */
export const spellingsOf = (name: string): string[] => TOOLS.find((tool) => tool.names.some((one) => one.toLowerCase() === name.toLowerCase()))?.names ?? [name];

/**
 * Whether a line of the person's files names a tool. "maybe" is a line with its letters that may mean something else
 * ("Go to market", or a short form of UNSURE): the app then asks nothing about it and does not count it as used.
 */
export function namesTool(line: string, name: string): "yes" | "maybe" | "no" {
  if (toolsIn(line).includes(name)) return "yes";
  const short = UNSURE[spellingsOf(name)[0]!];
  if (short && finderOf(short, "")!.test(line)) return "maybe";
  return new RegExp(`(?<![A-Za-z0-9])(?:${spellingsOf(name).map(spelled).join("|")})(?![A-Za-z0-9])`, name.length < 5 ? "" : "i").test(line) ? "maybe" : "no";
}

export type ToolAnswer = "yes" | "no" | "skip";
/** What the job page says under a request that names a tool (#733). Only `no`, the person's own answer, says it is missing. */
export type ToolNote = { requestId: string; name: string } & (
  | { state: "yes"; where: string }
  | { state: "no" }
  | { state: "ask" });
