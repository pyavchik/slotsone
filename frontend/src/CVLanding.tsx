import { Link } from 'react-router-dom';
import './cvLanding.css';

const CV_PDF_PATH = '/QA_Oleksander_Pyavchik_CV.pdf';
const SLOTS_DEMO_PATH = '/login?demo=1';
const ADMIN_PATH = '/admin';
const ALLURE_REPORT_PATH = '/allure-report';

const HIGHLIGHTS = [
  { title: '7+ years', text: 'iGaming & web QA' },
  { title: 'Playwright + TS', text: 'UI and GraphQL API' },
  { title: 'AI-driven QA', text: 'Claude Code, Zephyr, Jira' },
];

const AI_WORKFLOW = [
  {
    title: 'Draft',
    text: 'Parallel AI agents turn requirements into Zephyr test cases.',
  },
  {
    title: 'Review',
    text: 'A second AI reviews the cases, removes duplicates and checks spec coverage.',
  },
  {
    title: 'Verify',
    text: 'Agents test each Jira ticket: every user role, 3 viewports, the Figma design and an edge-case checklist.',
  },
  {
    title: 'Challenge',
    text: 'An independent second AI reviews the result. No evidence, no pass.',
  },
  {
    title: 'Decide',
    text: 'I check the evidence and make the final verdict.',
  },
];

const EXPERIENCE = [
  {
    role: 'QA Engineer',
    company: 'Crew Matrix',
    meta: 'Jun 2026 – Present · Remote',
    highlights: [
      'Built QA from scratch: test strategy, bug-report standards, production-verified releases.',
      'Grew Zephyr tests from 19 to 283 in one day, then 590 Jira-linked, via parallel AI agents.',
      'Built Playwright + TypeScript UI and GraphQL API tests: PR smoke gate, nightly CI, Zephyr sync.',
      'Made CI trustworthy: fixed false-green nightlies and silent skips; zero failures, zero flaky tests.',
      'Built an AI ticket-testing pipeline (Claude Code): every role, 3 viewports, Figma check, independent second-AI review; an unattended bot drafts verdicts.',
    ],
  },
  {
    role: 'QA Engineer',
    company: 'Bestprice',
    meta: '2025 – 2026 · Remote',
    highlights: [
      'Built QA strategy and test process from scratch for an e-commerce product.',
      'Wrote Zephyr test cases and Jira bug reports from Confluence requirements.',
      'Automated regression with TypeScript, Playwright and Allure.',
    ],
  },
  {
    role: 'QA Automation Engineer',
    company: 'EG',
    meta: '2021 – 2025 · Remote',
    highlights: [
      'Extended and maintained a large regression suite, stable across environments, in a team of 5.',
      'Used AI tools to speed up test generation and maintenance.',
    ],
  },
  {
    role: 'QA Automation Engineer',
    company: 'Digicode',
    meta: '2019 – 2021 · Kyiv',
    highlights: [
      'Tested an online casino platform and HTML5 slots through all development phases.',
      'Built UI end-to-end and API automation for game server and payment integrations.',
      'Wrote test plans for game mechanics, RTP and bonuses; built JMeter load tests.',
    ],
  },
  {
    role: 'Manual/Automation QA',
    company: 'Innovation Group',
    meta: '2014 – 2019 · Odesa',
    highlights: [
      'Tested HTML5 slots, roulette, card games and payments across browsers and devices.',
      'Validated game rules, payout tables and RTP; wrote certification docs; automated with Java.',
    ],
  },
];

const SKILLS = [
  {
    group: 'Testing',
    items: 'Functional, regression, integration, API, test design, root cause analysis',
  },
  {
    group: 'Automation',
    items: 'Playwright, TypeScript, Java, Selenide, Rest Assured, TestNG, Cucumber',
  },
  { group: 'API & Tools', items: 'REST, GraphQL, Postman, DevTools, SQL, JMeter' },
  { group: 'CI/CD', items: 'GitHub Actions, Jenkins, GitLab CI, Docker, Git' },
  { group: 'Management', items: 'Jira, Zephyr, Confluence, Allure' },
  { group: 'AI', items: 'Claude Code, multi-agent workflows, MCP, AI-assisted test design' },
];

interface PortfolioItem {
  id: string;
  title: string;
  text: string;
  href: string;
  /** Route inside this SPA — navigates in place instead of opening a new tab. */
  internal?: boolean;
}

const PORTFOLIO: { group: string; items: PortfolioItem[] }[] = [
  {
    group: 'Manual QA',
    items: [
      {
        id: 'test-cases',
        title: 'Test Cases',
        text: 'Structured cases for the slots platform',
        href: '/test-cases.html',
      },
      {
        id: 'bug-reports',
        title: 'Bug Reports',
        text: 'Real defects with steps and evidence',
        href: '/bug-report.html',
      },
      {
        id: 'test-design',
        title: 'Test Design',
        text: 'Test design techniques applied to slots',
        href: '/test-design.html',
      },
      {
        id: 'requirements',
        title: 'Requirements (SRS)',
        text: 'Software requirements specification',
        href: '/requirements.html',
      },
      {
        id: 'qa-strategy',
        title: 'QA Strategy',
        text: 'Scope, test levels and quality risks',
        href: '/qa-strategy.html',
      },
      {
        id: 'exploratory',
        title: 'Exploratory Testing',
        text: 'Session-based testing of a slot game',
        href: '/exploratory-testing.html',
      },
      {
        id: 'tm-requirements',
        title: 'Time Machine SRS',
        text: 'Requirements for a bonus-feature slot',
        href: '/time-machine-requirements.html',
      },
      {
        id: 'tm-test-cases',
        title: 'Time Machine Test Cases',
        text: 'Test cases written from that SRS',
        href: '/time-machine-test-cases.html',
      },
    ],
  },
  {
    group: 'Automation & API',
    items: [
      {
        id: 'playwright',
        title: 'Playwright + TypeScript',
        text: 'E2E framework with page objects and CI',
        href: '/playwright.html',
      },
      {
        id: 'allure-report',
        title: 'Allure Report',
        text: 'Published results of a real test run',
        href: ALLURE_REPORT_PATH,
      },
      {
        id: 'java-automation',
        title: 'Java Automation',
        text: 'Selenide, Rest Assured, TestNG, Cucumber',
        href: '/java-automation.html',
      },
      {
        id: 'python-automation',
        title: 'Python Automation',
        text: 'Pytest for API, UI and AWS checks',
        href: '/python-automation.html',
      },
      {
        id: 'postman',
        title: 'Postman',
        text: 'API collection for auth, spins and history',
        href: '/postman-tests.html',
      },
      {
        id: 'swagger',
        title: 'Swagger API Docs',
        text: 'Live OpenAPI docs for this platform',
        href: '/api-docs',
      },
      {
        id: 'graphql',
        title: 'GraphQL Testing',
        text: 'Queries, mutations and error handling',
        href: '/graphql-testing.html',
      },
      {
        id: 'network-testing',
        title: 'Network Testing',
        text: 'Request interception and failure simulation',
        href: '/network-testing.html',
      },
      {
        id: 'visual-regression',
        title: 'Visual Regression',
        text: 'Screenshot comparison across viewports',
        href: '/visual-regression.html',
      },
      {
        id: 'responsive',
        title: 'Responsive Testing',
        text: 'Phones, tablets and orientation changes',
        href: '/responsive-testing.html',
      },
      {
        id: 'localization',
        title: 'Localization (i18n)',
        text: 'Currencies, formats and long-text layouts',
        href: '/localization-testing.html',
      },
    ],
  },
  {
    group: 'iGaming & Performance',
    items: [
      {
        id: 'slots-demo',
        title: 'Slots Demo',
        text: 'Play the slots and roulette, no sign-up',
        href: SLOTS_DEMO_PATH,
        internal: true,
      },
      {
        id: 'game-math',
        title: 'Game Math / RTP',
        text: 'RTP, volatility and paytable math',
        href: '/game-math.html',
      },
      {
        id: 'jmeter-rtp',
        title: 'JMeter RTP',
        text: 'How an RTP bug was found and fixed',
        href: '/jmeter-rtp.html',
      },
      {
        id: 'jmeter-load',
        title: 'JMeter Load Testing',
        text: 'Game API behaviour under load',
        href: '/jmeter-load.html',
      },
    ],
  },
  {
    group: 'Tools',
    items: [
      {
        id: 'jira',
        title: 'Jira',
        text: 'Backlog, Scrum board and bug workflow',
        href: '/jira.html',
      },
      {
        id: 'zephyr',
        title: 'Zephyr',
        text: 'Test cases, cycles and traceability',
        href: '/zephyr.html',
      },
      {
        id: 'sql',
        title: 'SQL',
        text: 'Queries for validating game data',
        href: '/sql.html',
      },
    ],
  },
];

function PortfolioCard({ id, title, text, href, internal }: PortfolioItem) {
  const shared = { className: 'cv-card', 'data-testid': `cv-card-${id}` };
  const body = (
    <>
      <h4>{title}</h4>
      <p>{text}</p>
    </>
  );

  return internal ? (
    <Link to={href} {...shared}>
      {body}
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" {...shared}>
      {body}
    </a>
  );
}

export function CVLanding() {
  return (
    <div className="cv-page">
      <header className="cv-topbar">
        <div className="cv-container cv-topbar-inner">
          <span className="cv-brand">Oleksander Pyavchik</span>
          <nav className="cv-actions" aria-label="Primary actions">
            <a
              className="cv-btn cv-btn--primary"
              href={CV_PDF_PATH}
              target="_blank"
              rel="noreferrer"
              data-testid="cv-download-pdf"
            >
              Download PDF CV
            </a>
            <Link to={SLOTS_DEMO_PATH} className="cv-btn" data-testid="cv-open-slots">
              Slots Demo
            </Link>
            <a className="cv-btn" href={ADMIN_PATH} data-testid="cv-admin">
              Admin Panel
            </a>
            <a
              className="cv-btn"
              href={ALLURE_REPORT_PATH}
              target="_blank"
              rel="noreferrer"
              data-testid="cv-allure-report"
            >
              Allure Report
            </a>
          </nav>
        </div>
      </header>

      <main className="cv-container cv-main">
        <section className="cv-hero">
          <div className="cv-identity">
            <img
              src="/cv-photo.png"
              alt="Oleksander Pyavchik"
              className="cv-photo"
              width="128"
              height="128"
            />
            <div>
              <h1 className="cv-title" data-testid="cv-title">
                Oleksander Pyavchik
              </h1>
              <p className="cv-headline">
                QA Engineer · Manual + Automation (Playwright / TypeScript) · AI-assisted testing ·
                iGaming
              </p>
              <ul className="cv-contacts" aria-label="Contact information">
                <li>
                  <a href="mailto:pyavchik@gmail.com">pyavchik@gmail.com</a>
                </li>
                <li>
                  <a href="tel:+380639977874">+380 63 997 7874</a>
                </li>
                <li>Odesa, Ukraine</li>
              </ul>
            </div>
          </div>

          <ul className="cv-highlights" aria-label="Highlights">
            {HIGHLIGHTS.map(({ title, text }) => (
              <li key={title}>
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ul>

          <p className="cv-summary">
            QA Engineer with 7+ years of experience and an iGaming background in casino platforms,
            slots, RTP and payments. Strong in manual web, API and regression testing, with
            Playwright + TypeScript automation. At Crew Matrix, built QA and AI-driven testing from
            scratch.
          </p>
        </section>

        <section
          className="cv-section"
          aria-labelledby="cv-ai-heading"
          data-testid="cv-ai-workflow"
        >
          <h2 id="cv-ai-heading">AI-Driven QA Workflow</h2>
          <p className="cv-lead">From requirements to verdict: AI does the volume, I decide.</p>
          <ol className="cv-steps">
            {AI_WORKFLOW.map(({ title, text }) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="cv-section" aria-labelledby="cv-experience-heading">
          <h2 id="cv-experience-heading">Experience</h2>
          {EXPERIENCE.map(({ role, company, meta, highlights }) => (
            <article key={company} className="cv-job">
              <div className="cv-job-head">
                <h3>
                  {role}, <strong>{company}</strong>
                </h3>
                <p>{meta}</p>
              </div>
              <ul>
                {highlights.map((highlight) => (
                  <li key={highlight}>{highlight}</li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        <section className="cv-section" aria-labelledby="cv-skills-heading">
          <h2 id="cv-skills-heading">Skills</h2>
          <dl className="cv-skills">
            {SKILLS.map(({ group, items }) => (
              <div key={group}>
                <dt>{group}</dt>
                <dd>{items}</dd>
              </div>
            ))}
            <div>
              <dt>Languages</dt>
              <dd>Ukrainian · English</dd>
            </div>
          </dl>
        </section>

        <section
          className="cv-section"
          aria-labelledby="cv-portfolio-heading"
          data-testid="cv-portfolio"
        >
          <h2 id="cv-portfolio-heading">Portfolio</h2>
          <p className="cv-lead">Work samples built around a working slots platform.</p>
          {PORTFOLIO.map(({ group, items }) => (
            <div key={group} className="cv-portfolio-group">
              <h3>{group}</h3>
              <div className="cv-cards">
                {items.map((item) => (
                  <PortfolioCard key={item.id} {...item} />
                ))}
              </div>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
