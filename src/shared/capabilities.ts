// The universal capability list (#352): the kinds of work any posting asks for and any career record can show, across
// fields (customer, sales, product, operations, finance, data, engineering, AI, design, people). Each capability lists
// the words postings and evidence use for it, as regular-expression fragments matched on word boundaries. The app builds
// the candidate's capability map from these (electron/capability-map.ts); nothing here is about one candidate.

export type Capability = {
  id: string;
  name: string;
  terms: string[];
  /** Narrower kinds a posting means when it names this one. */
  related?: string[];
};

export const CAPABILITIES: Capability[] = [
  // Customer-facing work
  { id: "discovery-presales", name: "Technical discovery and presales", terms: ["discovery", "pre-?sales", "demos?", "demonstrations?", "proofs? of concept", "pocs?", "solution selling", "rfps?", "technical win"] },
  { id: "implementation-onboarding", name: "Customer implementation and onboarding", terms: ["implementations?", "onboard\\w*", "deployments? for customers", "go-?live", "rollouts?", "customer deployments?", "forward[- ]deployed", "professional services"] },
  { id: "solution-design", name: "Solution design and architecture", terms: ["solution design", "solutions? architect\\w*", "architect\\w*", "technical design", "system design", "scop\\w+ (?:solutions?|projects?)"] },
  { id: "integrations-apis", name: "Integrations and APIs", terms: ["integrations?", "apis?", "rest(?:ful)?", "graphql", "webhooks?", "sdks?", "connectors?"] },
  { id: "troubleshooting-support", name: "Troubleshooting and technical support", terms: ["troubleshoot\\w*", "troubleshot", "debug\\w*", "root[- ]cause", "escalations?", "incidents?", "technical support", "support tickets?", "issue resolution", "triag\\w*"] },
  { id: "customer-success", name: "Customer success and retention", terms: ["customer success", "retention", "renewals?", "churn", "adoption", "health scores?", "qbrs?", "business reviews?", "expansion"] },
  { id: "account-management", name: "Account and relationship management", terms: ["account management", "accounts?", "relationships?", "client(?:s|-facing)?", "customer-facing", "stakeholders?"] },
  { id: "sales-pipeline", name: "Sales and pipeline", terms: ["sales", "quotas?", "pipeline generation", "prospect\\w*", "closing", "deals?", "revenue", "bookings", "outbound", "lead generation"] },
  { id: "communication-translation", name: "Explaining technical work to non-technical people", terms: ["non-technical", "translat\\w+ (?:technical|business)", "explain\\w*", "present\\w*", "workshops?", "executive communication"] },
  { id: "training-enablement", name: "Training and enablement", terms: ["training", "enablement", "taught", "teach\\w*", "workshops?", "onboarding materials", "playbooks?", "mentor\\w*"] },
  { id: "documentation", name: "Documentation and technical writing", terms: ["documentation", "technical writing", "runbooks?", "knowledge base", "guides?", "readmes?", "specs?"] },
  // Product, project, operations
  { id: "product-management", name: "Product management", terms: ["product management", "roadmaps?", "product requirements", "prds?", "prioritiz\\w*", "user stories", "product strategy", "feature requests?"] },
  { id: "project-management", name: "Project and program management", terms: ["project management", "program management", "timelines?", "milestones?", "deliver\\w* on time", "cross-functional", "coordinat\\w*", "agile", "scrum", "jira"] },
  { id: "requirements-gathering", name: "Requirements gathering and business analysis", terms: ["requirements gathering", "business requirements", "business analysis", "gather\\w* requirements", "use cases?", "workflows?", "process mapping"] },
  { id: "process-operations", name: "Process improvement and operations", terms: ["process improvement", "operations", "operational", "efficien\\w*", "streamlin\\w*", "sops?", "workflow automation", "lean", "six sigma"] },
  { id: "automation-scripting", name: "Automation and scripting", terms: ["automat\\w*", "scripts?", "scripting", "bash", "zapier", "workflow tools?", "cron"] },
  // Data
  { id: "data-analysis", name: "Data analysis and SQL", terms: ["data analysis", "analy[sz]\\w*", "sql", "queries", "postgres\\w*", "mysql", "bigquery", "excel", "spreadsheets?", "metrics", "kpis?"] },
  { id: "dashboards-bi", name: "Dashboards and reporting", terms: ["dashboards?", "reporting", "(?:build|built|building|executive|operational|business|weekly|monthly|financial|custom) reports?", "looker", "tableau", "power ?bi", "visuali[sz]\\w*", "business intelligence"] },
  { id: "data-engineering", name: "Data pipelines and engineering", terms: ["data pipelines?", "etl", "elt", "data engineering", "data models?", "data modeling", "warehous\\w*", "dbt", "airflow", "spark", "kafka", "ingestion"] },
  // AI
  { id: "ai-llm", name: "AI and LLM applications", terms: ["ai", "llms?", "large language models?", "generative ai", "genai", "gpt", "gemini", "claude", "openai", "machine[- ]learning", "ml"], related: ["ai-agents", "ai-evals"] },
  { id: "ai-evals", name: "AI evaluation and testing", terms: ["evals?", "evaluations?", "evaluation tasks?", "benchmarks?", "model quality", "llm testing", "graders?", "rubrics?"] },
  { id: "ai-agents", name: "AI agents and tool use", terms: ["agents?", "agentic", "tool use", "function calling", "mcp", "multi-agent", "adk", "langchain", "langgraph"] },
  { id: "prompt-rag", name: "Prompting and retrieval", terms: ["prompts?", "prompt engineering", "rag", "retrieval", "embeddings?", "vector (?:search|databases?|stores?)", "semantic search", "fine-?tun\\w*"] },
  // Engineering
  { id: "software-engineering", name: "Software engineering", terms: ["software engineering", "software development", "production (?:software|code|systems?)", "ship\\w* (?:software|code|features?|products?)", "coding", "programming", "python", "java(?:script)?", "typescript", "go(?:lang)?", "c\\+\\+", "c#", "kotlin", "ruby", "full[- ]?stack"] },
  { id: "backend-services", name: "Backend services", terms: ["backend", "back-end", "services?", "microservices?", "node(?:\\.js)?", "fastapi", "django", "flask", "servers?"] },
  { id: "frontend-web", name: "Frontend and web apps", terms: ["frontend", "front-end", "react", "web apps?", "web applications?", "ui", "html", "css", "next\\.js"] },
  { id: "cloud-devops", name: "Cloud and DevOps", terms: ["cloud", "aws", "gcp", "google cloud", "azure", "docker", "containers?", "containeri[sz]\\w*", "kubernetes", "k8s", "ci/?cd", "devops", "terraform", "infrastructure"] },
  { id: "databases", name: "Databases", terms: ["databases?", "postgres\\w*", "mysql", "mongodb", "redis", "schemas?", "indexing"] },
  { id: "version-control", name: "Version control and code collaboration", terms: ["version control", "source control", "git", "github", "gitlab", "bitbucket", "branch(?:es|ing)?", "pull requests?", "merge requests?", "repositor(?:y|ies)", "code reviews?"] },
  { id: "testing-qa", name: "Testing and quality", terms: ["testing", "tests?", "qa", "quality assurance", "test automation", "unit tests?", "integration tests?", "pytest", "selenium", "playwright"] },
  { id: "security-compliance", name: "Security and compliance", terms: ["security", "compliance", "soc ?2", "hipaa", "gdpr", "privacy", "access control", "encryption", "audits?"] },
  // Business functions
  { id: "finance-forecasting", name: "Finance, budgeting, and forecasting", terms: ["financ\\w*", "budget\\w*", "forecast\\w*", "p&l", "financial model\\w*", "fp&a", "cost (?:analysis|optimi[sz]\\w*)", "pricing"] },
  { id: "accounting", name: "Accounting", terms: ["accounting", "reconcil\\w*", "ledgers?", "accounts (?:payable|receivable)", "invoic\\w*", "month-end", "(?:month|year|quarter)(?:-|\\s)end close", "monthly close", "clos(?:e|es|ed|ing) (?:the |our |their )?(?:monthly |quarterly |annual )?books", "books closed", "gaap"] },
  { id: "marketing", name: "Marketing and campaigns", terms: ["marketing", "campaigns?", "seo", "content marketing", "brand\\w*", "social media", "email marketing", "growth"] },
  { id: "design-ux", name: "Design and user research", terms: ["ux", "ui/ux", "product design", "visual design", "user research", "usability", "figma", "prototyp\\w*", "wireframes?", "user interviews?"] },
  { id: "research", name: "Research", terms: ["research\\w*", "experiments?", "studies", "literature", "hypothes\\w+"] },
  { id: "recruiting-people", name: "Recruiting and people operations", terms: ["recruit\\w*", "hiring", "talent acquisition", "sourcing candidates", "interviewing candidates", "hr", "people operations"] },
  { id: "leadership", name: "Leading and managing people", terms: ["led a team", "lead\\w* (?:a |the )?team", "manag\\w+ (?:a |the )?team", "people management", "direct reports?", "team lead", "leadership", "hir\\w+ and (?:train|mentor)\\w*"] },
  { id: "ownership-startup", name: "Ownership in fast-moving teams", terms: ["startups?", "early-stage", "zero to one", "0 ?to ?1", "end[- ]to[- ]end", "ownership", "owned", "founding"] },
  // Hands-on and service work
  { id: "patient-care", name: "Patient and personal care", terms: ["patients?", "nurses?", "patient care", "bedside", "vital signs", "vitals", "medication\\w*", "care plans?", "caregiv\\w*", "nursing", "wound care", "phlebotomy", "charting", "childcare"] },
  { id: "logistics-warehouse", name: "Logistics, warehouse, and inventory", terms: ["logistics", "warehouse\\w*", "inventory", "forklifts?", "order picking", "packing", "freight", "supply chain", "dispatch\\w*", "stock(?:ing|room)", "procurement"] },
  { id: "trades-maintenance", name: "Trades, repair, and maintenance", terms: ["preventive maintenance", "equipment maintenance", "repairs?", "electrical", "plumbing", "hvac", "carpentry", "welding", "machin(?:ing|ist)", "blueprints?", "construction"] },
  { id: "safety", name: "Workplace safety", terms: ["osha", "safety (?:procedures?|standards?|inspections?|training|rules?|protocols?)", "food safety", "hazard\\w*", "ppe"] },
  { id: "food-hospitality", name: "Food service and hospitality", terms: ["food (?:service|preparation|prep)", "kitchens?", "restaurants?", "menus?", "hospitality", "hotels?", "guests?", "catering", "baristas?"] },
  { id: "retail-service", name: "Retail and customer service", terms: ["customer service", "retail", "cash (?:handling|register)", "cashiers?", "point of sale", "merchandis\\w*", "store operations"] },
  { id: "admin-support", name: "Office administration and scheduling", terms: ["administrative", "scheduling", "calendars?", "data entry", "filing", "front desk", "reception\\w*", "travel arrangements", "office management"] },
  { id: "legal", name: "Legal work and contracts", terms: ["legal", "contracts?", "litigation", "paralegal", "statutes?", "case (?:law|files?)", "discovery requests?"] },
  // Domains
  { id: "degree", name: "Degree and formal study", terms: ["degrees?", "b\\.\\s?s", "m\\.\\s?s", "b\\.\\s?a", "ph\\.?\\s?d", "bachelor'?s?", "master'?s?", "doctorate", "diploma", "graduated?", "computer science", "quantitative field"] },
  { id: "healthcare", name: "Healthcare", terms: ["health\\w*", "clinical", "medical", "patients?", "ehr", "hl7", "fhir"] },
  { id: "fintech", name: "Financial services", terms: ["fintech", "banking", "payments?", "lending", "insurance", "trading"] },
  { id: "education", name: "Education", terms: ["education\\w*", "edtech", "students?", "teachers?", "learning platforms?", "curriculum"] },
];

const MATCHERS = CAPABILITIES.map((capability) => ({
  id: capability.id,
  pattern: new RegExp(`(?:^|[^a-z0-9])(?:${capability.terms.join("|")})(?![a-z0-9])`, "i"),
}));

/** The capabilities a piece of text names, by id ("Built evals for LLM agents" → ai-evals, ai-llm, ai-agents). */
export function capabilitiesIn(text: string): string[] {
  return MATCHERS.filter((matcher) => matcher.pattern.test(text)).map((matcher) => matcher.id);
}

export const capabilityName = (id: string) => CAPABILITIES.find((capability) => capability.id === id)?.name ?? id;
