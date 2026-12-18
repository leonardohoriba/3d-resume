import type { Project } from './types';

/**
 * Projects derived from the CV's experience bullets, featured first and then newest first.
 * Projects at the current employer are featured. Metrics appear exactly as the CV states them.
 *
 * TODO(content): add `links` (repository, write-up, talk or demo) to any project that has a
 * public one. The CV lists no public links, so none are set and none may be invented.
 */
export const projects: Project[] = [
  {
    id: 'llm-chat-agent',
    title: 'LLM chat agent',
    org: 'SuperSim',
    experienceId: 'supersim',
    period: { start: '2025-06', end: null },
    summary:
      "I lead the development of the chat agent that talks to customers across all of SuperSim's brands and credit products. I designed its runtime in Java with Spring AI and custom orchestration: tool calling into lending, payments and CRM APIs, conversation state, RAG over the knowledge base, guardrails and PII redaction, and handoff to a human.",
    impact:
      'Together with the voice agent, cut human-handled customer communication from 100% to 5% across all company brands and credit products.',
    stack: ['Java', 'Spring AI', 'Tool calling', 'RAG', 'Guardrails/PII'],
    featured: true,
  },
  {
    id: 'voice-agent',
    title: 'Voice agent',
    org: 'SuperSim',
    experienceId: 'supersim',
    period: { start: '2025-06', end: null },
    // TODO(content): more detail on the voice agent (architecture, Leonardo's part in it). The CV
    // only says he co-built it and that it handles phone calls.
    summary:
      'I co-built the voice agent that handles customer phone calls, working alongside the LLM chat agent.',
    impact:
      'Together with the chat agent, cut human-handled customer communication from 100% to 5% across all company brands and credit products.',
    // TODO(content): confirm the stack. The CV lists speech-to-text and text-to-speech among the
    // skills without tying them to a project.
    stack: ['LLM agents', 'Speech-to-text', 'Text-to-speech'],
    featured: true,
  },
  {
    id: 'llm-evals-routing',
    title: 'LLM evaluations and multi-provider routing',
    org: 'SuperSim',
    experienceId: 'supersim',
    period: { start: '2025-06', end: null },
    summary:
      'I built evaluation pipelines (golden sets, LLM-as-judge, regression runs) that validated cheaper models at equal quality, plus routing across OpenAI, Anthropic Claude, Google Gemini and Amazon Bedrock with automatic fallback on latency spikes or outages.',
    impact: 'Cut LLM cost per conversation by more than 5x.',
    stack: ['OpenAI', 'Anthropic Claude', 'Google Gemini', 'Amazon Bedrock', 'LLM-as-judge'],
    featured: true,
  },
  {
    id: 'message-analyzer',
    title: 'Message Analyzer',
    org: 'SuperSim',
    experienceId: 'supersim',
    period: { start: '2025-06', end: null },
    summary:
      'I built an LLM platform that analyzes customer communications for sentiment, compliance, CSAT drivers and fraud signals, with prompt templates, batch execution, audio transcription and a React UI. Its results feed daily Superset dashboards.',
    impact: 'Enabled AI analysis of 100% of customer communications.',
    stack: ['LLMs', 'Audio transcription', 'React', 'Apache Superset'],
    featured: true,
  },
  {
    id: 'lending-microservices',
    title: 'Lending platform microservices',
    org: 'SuperSim',
    experienceId: 'supersim',
    period: { start: '2025-06', end: null },
    summary:
      'I develop and maintain Spring Boot microservices for the consumer-lending platform: REST APIs, JMS on ActiveMQ Artemis, high-throughput PostgreSQL and Redis, tested with Testcontainers and deployed to Nomad through GitLab CI.',
    // TODO(content): a metric for this work, if there is one. The CV gives none.
    impact: 'The services behind the recurring-customers product of the lending platform.',
    stack: [
      'Java',
      'Spring Boot',
      'ActiveMQ Artemis',
      'PostgreSQL',
      'Redis',
      'Testcontainers',
      'GitLab CI',
      'Nomad',
    ],
    featured: true,
  },
  {
    id: 's3-lakehouse',
    title: 'S3 lakehouse',
    org: 'SuperSim',
    experienceId: 'supersim',
    period: { start: '2024-03', end: '2025-06' },
    summary:
      'I implemented a lakehouse on S3 with Apache Iceberg and Trino, enabling federated SQL across PostgreSQL databases and object storage without loading the transactional systems, then migrated application logs and historical tables into it via Logstash.',
    impact:
      'Migrated more than 100 TB, cutting storage cost for rarely accessed data while keeping SQL access through Trino.',
    stack: ['AWS S3', 'Apache Iceberg', 'Trino', 'PostgreSQL', 'Logstash'],
    featured: true,
  },
  {
    id: 'macro-monitoring',
    title: 'Macro monitoring platform',
    org: 'Kapitalo Investimentos',
    experienceId: 'kapitalo',
    period: { start: '2023-07', end: '2024-02' },
    summary:
      "I built from scratch a platform that monitors global indices, commodities, FX and rates in near real time, structuring vendor data into a curated PostgreSQL database that powered the desk's macro research. Its ingestion layer made the most of the daily Bloomberg, Refinitiv and FactSet API quotas and fed Excel workflows.",
    impact: 'Covered 300+ instruments in near real time and cut paid external data queries.',
    stack: ['Python', 'Streamlit', 'PostgreSQL', 'Bloomberg', 'Refinitiv', 'FactSet', 'Excel'],
    featured: false,
  },
  {
    id: 'payroll-automation',
    title: 'Payroll closing automation',
    org: 'Stone',
    experienceId: 'stone',
    period: { start: '2022-03', end: '2023-07' },
    summary:
      'I automated the routines of the payroll closing process, encoding complex business rules for taxes, leaves, vacation and benefits.',
    impact: 'Reduced payroll closing from a month-long effort to a few hours.',
    // TODO(content): the CV does not name the stack used for this project.
    stack: [],
    featured: false,
  },
  {
    id: 'tms-platform',
    title: 'Transportation management system',
    org: 'Sinerlog',
    experienceId: 'sinerlog',
    period: { start: '2021-06', end: '2022-01' },
    summary:
      'I shipped early features for the web platform of a B2B transportation management system (TMS).',
    impact: 'Logistics teams could track loads, routes and status in one workflow.',
    stack: ['React'],
    featured: false,
  },
];
