import '../styles/apps-skills.css';

import type { LucideIcon } from 'lucide-preact';
import { BrainCircuit, Cloud, CodeXml, Database, Server, Sparkles } from 'lucide-preact';
import { skills, ui } from '../../content';
import type { AppProps } from './types';

/** An icon per skill group id; a group added later gets the generic one. */
const GROUP_ICONS: Readonly<Record<string, LucideIcon>> = {
  languages: CodeXml,
  backend: Server,
  'ai-llm': BrainCircuit,
  data: Database,
  'cloud-infra': Cloud,
};

/** The skill groups from the CV, each as a card with a cloud of tags. */
export default function Skills({ windowId }: AppProps) {
  const id = (name: string) => `${windowId}-${name}`;
  return (
    <div class="app skills">
      {/* A div: a header here would be one more banner landmark (axe). */}
      <div class="skills-header">
        <h3 class="app-title">{ui.apps.skills}</h3>
        <p class="app-lead">{ui.skillsApp.lead}</p>
      </div>
      <div class="skills-groups">
        {skills.map((group) => {
          const Icon = GROUP_ICONS[group.id] ?? Sparkles;
          return (
            <section key={group.id} class="skills-group" aria-labelledby={id(group.id)}>
              <div class="skills-group__head">
                <span class="skills-group__icon" aria-hidden="true">
                  <Icon />
                </span>
                <h4 id={id(group.id)} class="skills-group__title">
                  {group.label}
                </h4>
              </div>
              <ul class="app-tags skills-cloud">
                {group.items.map((item) => (
                  <li key={item} class="app-tag skills-tag">
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
