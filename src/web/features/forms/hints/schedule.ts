import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/trigger-schedule (its schema has descriptions; durable params need general.scheduler.durable). */
export const scheduleHints: ModuleHints = localized({
  type: '@runnerty-trigger-schedule',
  title: text('title.schedule'),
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
    schedule_interval: { label: text('schedule.when'), help: text('schedule.when.help') },
    start_date: {
      label: text('schedule.from'),
      placeholder: '2030-01-31T00:00:00Z',
      help: text('schedule.from.help')
    },
    end_date: {
      label: text('schedule.until'),
      placeholder: '2030-12-31T23:59:59Z',
      help: text('schedule.until.help')
    },
    deadline: {
      label: text('schedule.deadline'),
      widget: 'text',
      placeholder: '90m',
      help: text('schedule.deadline.help')
    },
    missed: {
      label: text('schedule.missed'),
      help: text('schedule.missed.help')
    },
    interrupted: {
      label: text('schedule.interrupted'),
      help: text('schedule.interrupted.help')
    },
    missed_max_age: {
      label: text('schedule.missedMaxAge'),
      widget: 'text',
      placeholder: '6h',
      help: text('schedule.missedMaxAge.help')
    },
    calendars: {
      label: text('label.calendars'),
      fields: {
        allow: { label: text('label.onlyOn'), help: text('schedule.allow.help') },
        disallow: { label: text('label.neverOn'), help: text('schedule.disallow.help') }
      }
    }
  }
});
