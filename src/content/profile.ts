import type { Profile } from './types';

export const profile: Profile = {
  name: 'Leonardo Horiba',
  headline: 'Software Engineer — Backend (Java, Spring Boot) & Applied AI (LLM Agents)',
  location: 'Rio de Janeiro, Brazil',
  summary:
    "I'm a software engineer with 5+ years of building production systems in fintech. At SuperSim I lead the LLM chat agent that, together with the voice agent, cut human-handled customer communication from 100% to 5%, and I develop the Java and Spring Boot microservices behind the consumer-lending platform. My background is in data engineering (an S3 lakehouse, Airflow and BigQuery) and in market-data systems for a hedge fund.",
  story: [
    "Hi, I'm Leonardo, a software engineer based in Rio de Janeiro, Brazil. These days I spend my time on Java backends and on the LLM agents that talk to a lending company's customers.",
    'I studied Computer Engineering at the Instituto Militar de Engenharia (IME), where admission comes through a highly selective national exam. From August to December 2022, during my degree, I was a research student at the University of Ottawa, working on cloud robotics and telemetry.',
    'In 2021 I joined Sinerlog and shipped early features for the web platform (React) of its B2B transportation management system, so logistics teams could track loads, routes and status in one workflow. In 2022 I moved to Stone as a data engineer, building GCP and BigQuery pipelines with Airflow and Python for People Analytics. There I automated the payroll closing routines, with all their rules for taxes, leaves, vacation and benefits, and a month-long effort came down to a few hours.',
    'At Kapitalo Investimentos, a multi-strategy hedge fund, I worked as a quantitative researcher. I built a macro monitoring platform from scratch that follows more than 300 instruments in near real time, and a market-data ingestion layer that made the most of the daily Bloomberg, Refinitiv and FactSet quotas and cut paid external data queries.',
    'I joined SuperSim, a Brazilian consumer-lending fintech, in 2024 as a data engineer. I built its S3 lakehouse on Apache Iceberg and Trino and moved more than 100 TB of logs and historical tables into it. In 2025 I became a software engineer there: I lead the LLM chat agent and co-built the voice agent that handles phone calls, and together they took human-handled customer communication from 100% to 5%. I also develop the Spring Boot microservices behind the lending platform, and I built Message Analyzer, which lets AI analyze every customer conversation.',
    'Along the way I did a postgraduate specialization (MBA) in Data Science and Analytics at USP/Esalq. I speak Portuguese, English and Spanish.',
    // TODO(content): a closing paragraph about life outside work and the kind of work Leonardo
    // wants next. Neither is in the CV.
  ],
  email: 'leohoriba@gmail.com',
  links: {
    linkedin: 'https://www.linkedin.com/in/leonardohoriba/',
    github: 'https://github.com/leonardohoriba',
  },
  languages: [
    { name: 'Portuguese', code: 'pt', level: 'Native' },
    { name: 'English', code: 'en', level: 'Full professional' },
    { name: 'Spanish', code: 'es', level: 'Professional working' },
  ],
  // TODO(content): a profile photo. Until then the UI shows the initials.
  avatar: null,
  resumeUrl: 'https://drive.google.com/file/d/1N6Wxqt_UOn68qiFNWCeOSMNy7KexwHOD/view?usp=sharing',
};

/** Initials of the first and last names, for the avatar and the monogram: `LH`. */
export function initials(name: string = profile.name): string {
  const parts = name.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
