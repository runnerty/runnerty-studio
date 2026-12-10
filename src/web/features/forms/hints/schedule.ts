import type { ModuleHints } from '../types.ts';

/** @runnerty/trigger-schedule (its schema has descriptions; durable params need general.scheduler.durable). */
export const scheduleHints: ModuleHints = {
  type: '@runnerty-trigger-schedule',
  title: 'Schedule',
  order: [
    'schedule_interval',
    'start_date',
    'end_date',
    'deadline',
    'missed',
    'interrupted',
    'missed_max_age',
    'calendars'
  ],
  fields: {
    schedule_interval: { label: 'When', help: 'A cron expression of 5 fields (6 with seconds first).' },
    start_date: { label: 'From', placeholder: '2030-01-31T00:00:00Z', help: 'Not started before this date (ISO).' },
    end_date: { label: 'Until', placeholder: '2030-12-31T23:59:59Z', help: 'Not started from this date (ISO).' },
    deadline: {
      label: 'Deadline',
      widget: 'text',
      placeholder: '90m',
      help: 'Each occurrence must end well within this time of its scheduled date, else on_deadline.'
    },
    missed: {
      label: 'Missed occurrences',
      help: 'While Runnerty was stopped: run them all, only the last, or skip them. Durable scheduler only.'
    },
    interrupted: {
      label: 'If interrupted',
      help: 'Running when Runnerty stopped: hold it as interrupted, or run it again. Durable scheduler only.'
    },
    missed_max_age: {
      label: 'Missed max age',
      widget: 'text',
      placeholder: '6h',
      help: 'Missed occurrences older than this never run.'
    },
    calendars: {
      label: 'Calendars',
      fields: {
        allow: { label: 'Only on', help: 'A calendar of the config: only its dates start the chain.' },
        disallow: { label: 'Never on', help: 'A calendar of the config: its dates never start the chain.' }
      }
    }
  }
};
