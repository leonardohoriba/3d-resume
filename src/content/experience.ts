import type { Experience } from './types';

/**
 * Work history from the CV, newest first. Metrics are published exactly as the CV states them.
 * Ids are referenced by `projects.ts`; rename one only together with its projects.
 */
export const experience: Experience[] = [
  {
    id: 'supersim',
    company: 'SuperSim',
    companyNote: 'Brazilian consumer-lending fintech',
    location: 'São Paulo, Brazil',
    roles: [
      {
        title: 'Software Engineer',
        start: '2025-06',
        end: null,
        highlights: [
          'Reduced human-handled customer communication from 100% to 5% across all company brands and credit products by leading development of the LLM chat agent and co-building the voice agent (phone calls).',
          'Designed the agent runtime in Java with Spring AI and custom orchestration: tool calling into lending, payments and CRM APIs, conversation state, RAG over the knowledge base, guardrails and PII redaction, human handoff.',
          'Cut LLM cost per conversation by more than 5x with evaluation pipelines (golden sets, LLM-as-judge, regression runs) that validated cheaper models at equal quality, plus multi-provider routing across OpenAI, Anthropic Claude, Google Gemini and Amazon Bedrock with automatic fallback on latency spikes or outages.',
          'Develop and maintain Spring Boot microservices for the lending platform (recurring-customers product): REST APIs, JMS on ActiveMQ Artemis, high-throughput PostgreSQL, Redis, Testcontainers, GitLab CI deploys to Nomad.',
          'Built "Message Analyzer", an LLM platform enabling AI analysis of 100% of customer communications (sentiment, compliance, CSAT drivers, fraud signals) with prompt templates, batch execution, audio transcription and a React UI feeding daily Superset dashboards.',
        ],
        stack: [
          'Java',
          'Spring Boot',
          'Spring AI',
          'OpenAI',
          'Anthropic Claude',
          'Google Gemini',
          'Amazon Bedrock',
          'ActiveMQ Artemis',
          'PostgreSQL',
          'Redis',
          'Testcontainers',
          'GitLab CI',
          'Nomad',
          'React',
          'Apache Superset',
        ],
      },
      {
        title: 'Data Engineer',
        start: '2024-03',
        end: '2025-06',
        highlights: [
          'Implemented an S3 lakehouse with Apache Iceberg and Trino, enabling federated SQL across PostgreSQL databases and object storage without loading transactional systems.',
          'Migrated more than 100 TB of application logs and historical tables to the lakehouse via Logstash, cutting storage cost for rarely accessed data while keeping SQL access through Trino.',
          'Designed and operated Python/Airflow pipelines feeding the company data warehouse and anonymized third-party datasets.',
        ],
        stack: [
          'AWS S3',
          'Apache Iceberg',
          'Trino',
          'PostgreSQL',
          'Logstash',
          'Python',
          'Apache Airflow',
        ],
      },
    ],
  },
  {
    id: 'kapitalo',
    company: 'Kapitalo Investimentos',
    companyNote: 'Multi-strategy hedge fund',
    location: 'Rio de Janeiro, Brazil',
    roles: [
      {
        title: 'Quantitative Researcher',
        start: '2023-07',
        end: '2024-02',
        highlights: [
          "Built from scratch a macro monitoring platform covering 300+ instruments (global indices, commodities, FX, rates) in near real time, structuring vendor data into a curated PostgreSQL database that powered the desk's macro research (Python, Streamlit).",
          'Designed a market-data ingestion layer that maximized daily Bloomberg, Refinitiv and FactSet API quotas and integrated the curated database with Excel workflows, cutting paid external data queries.',
        ],
        stack: ['Python', 'Streamlit', 'PostgreSQL', 'Bloomberg', 'Refinitiv', 'FactSet', 'Excel'],
      },
    ],
  },
  {
    id: 'stone',
    company: 'Stone',
    companyNote: 'Payments fintech (Nasdaq: STNE)',
    location: 'São Paulo, Brazil',
    roles: [
      {
        title: 'Data Engineer',
        start: '2022-03',
        end: '2023-07',
        highlights: [
          'Built and maintained GCP/BigQuery pipelines with Airflow and Python delivering analyst-ready People Analytics datasets.',
          'Reduced the payroll closing process from a month-long effort to a few hours by automating routines that encode complex business rules (taxes, leaves, vacation, benefits).',
        ],
        stack: ['GCP', 'BigQuery', 'Apache Airflow', 'Python'],
      },
    ],
  },
  {
    id: 'sinerlog',
    company: 'Sinerlog',
    companyNote: 'B2B transportation management system (TMS)',
    location: 'Brazil',
    roles: [
      {
        title: 'Software Engineer',
        start: '2021-06',
        end: '2022-01',
        highlights: [
          'Shipped early features for the TMS web platform (React.js), enabling logistics teams to track loads, routes and status in one workflow.',
        ],
        stack: ['React'],
      },
    ],
  },
];
