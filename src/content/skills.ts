import type { SkillGroup } from './types';

/** Skill groups, in the CV's order and with the CV's items. */
export const skills: SkillGroup[] = [
  {
    id: 'languages',
    label: 'Programming languages',
    items: ['Java', 'Python', 'SQL', 'TypeScript/JavaScript'],
  },
  {
    id: 'backend',
    label: 'Backend',
    items: [
      'Spring Boot',
      'Spring AI',
      'Microservices',
      'REST APIs',
      'JMS/ActiveMQ',
      'Hibernate/JPA',
      'OAuth2',
      'Testcontainers',
      'React',
    ],
  },
  {
    id: 'ai-llm',
    label: 'AI / LLM',
    items: [
      'LLM agents',
      'Tool calling',
      'RAG',
      'Prompt engineering',
      'Evals (golden sets, LLM-as-judge)',
      'Guardrails/PII',
      'OpenAI',
      'Anthropic Claude',
      'Google Gemini',
      'Amazon Bedrock',
      'Speech-to-text/text-to-speech',
    ],
  },
  {
    id: 'data',
    label: 'Data',
    items: [
      'Apache Airflow',
      'Trino',
      'Apache Iceberg',
      'BigQuery',
      'Logstash',
      'Apache Superset',
      'Streamlit',
      'pandas',
    ],
  },
  {
    id: 'cloud-infra',
    label: 'Cloud / Infra',
    items: [
      'AWS (S3)',
      'GCP',
      'PostgreSQL',
      'Redis',
      'Docker',
      'GitLab CI/CD',
      'Nomad',
      'Consul',
      'Vault',
      'Grafana',
      'Elasticsearch',
    ],
  },
];
