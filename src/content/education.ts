import type { Education } from './types';

/** Education from the CV, in the CV's order (main degree first). */
export const education: Education[] = [
  {
    id: 'ime',
    institution: 'Instituto Militar de Engenharia',
    shortName: 'IME',
    credential: 'B.Eng.',
    field: 'Computer Engineering',
    note: 'Admission through a highly selective national exam',
    start: '2019',
    end: '2023',
  },
  {
    id: 'uottawa',
    institution: 'University of Ottawa',
    shortName: null,
    credential: 'Research Student',
    field: 'Computer Engineering',
    note: 'Cloud robotics and telemetry',
    start: '2022-08',
    end: '2022-12',
  },
  {
    id: 'usp-esalq',
    institution: 'University of São Paulo',
    shortName: 'USP/Esalq',
    credential: 'Postgraduate Specialization (MBA)',
    field: 'Data Science and Analytics',
    note: null,
    start: '2024',
    end: '2025',
  },
];
