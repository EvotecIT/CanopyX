using System;
using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddCalendarDefaults(Dictionary<string, string> defaults) {
        foreach (var entry in new Dictionary<string, string>(StringComparer.Ordinal) {
            [nameof(CalendarEditOccurrence)] = "Edit this occurrence",
            [nameof(CalendarRemoveOccurrence)] = "Remove this occurrence",
            [nameof(CalendarOccurrenceScope)] = "Only {date} changes; other dates of {title} stay as they are.",
            [nameof(CalendarSharedResources)] = "{count} {resources}",
            [nameof(CalendarResourceWindow)] = "{resources} {start}–{end} of {total}",
            [nameof(CalendarZoomed)] = "{zoom}, {range}",
            [nameof(CalendarLaneMore)] = "[one]Show {count} more event of {resource}, {date}[other]Show {count} more events of {resource}, {date}",
            [nameof(CalendarLaneEvents)] = "{resource}, {date}",
            [nameof(CalendarRecurrenceDaily)] = "every day",
            [nameof(CalendarRecurrenceDailyInterval)] = "every {count} days",
            [nameof(CalendarRecurrenceWeekly)] = "every week",
            [nameof(CalendarRecurrenceWeeklyInterval)] = "every {count} weeks",
            [nameof(CalendarRecurrenceMonthly)] = "every month",
            [nameof(CalendarRecurrenceMonthlyInterval)] = "every {count} months",
            [nameof(CalendarRecurrenceYearly)] = "every year",
            [nameof(CalendarRecurrenceYearlyInterval)] = "every {count} years",
            [nameof(CalendarRecurrenceOn)] = "on {days}",
            [nameof(CalendarRecurrenceOnDay)] = "{day}",
            [nameof(CalendarRecurrenceEvery)] = "every {days}",
            [nameof(CalendarRecurrenceEveryDay)] = "{day}",
            [nameof(CalendarRecurrenceWeekdays)] = "on weekdays",
            [nameof(CalendarRecurrenceWeekends)] = "on weekends",
            [nameof(CalendarRecurrenceDayRange)] = "{first} through {last}",
            [nameof(CalendarRecurrenceRangeDay)] = "{day}",
            [nameof(CalendarRecurrenceList)] = "{items} and {last}",
            [nameof(CalendarRecurrenceMonthDays)] = "[one]on day {days}[other]on days {days}",
            [nameof(CalendarRecurrenceLastDay)] = "on the last day of the month",
            [nameof(CalendarRecurrenceFirstWeekday)] = "the first {day}",
            [nameof(CalendarRecurrenceSecondWeekday)] = "the second {day}",
            [nameof(CalendarRecurrenceThirdWeekday)] = "the third {day}",
            [nameof(CalendarRecurrenceFourthWeekday)] = "the fourth {day}",
            [nameof(CalendarRecurrenceFifthWeekday)] = "the fifth {day}",
            [nameof(CalendarRecurrenceLastWeekday)] = "the last {day}",
            [nameof(CalendarRecurrenceInMonth)] = "in {month}",
            [nameof(CalendarRecurrenceOnDate)] = "on {date}",
            [nameof(CalendarRecurrenceAt)] = "at {time}",
            [nameof(CalendarRecurrenceTimes)] = "[one]{count} time[other]{count} times",
            [nameof(CalendarRecurrenceUntil)] = "until {date}",
            [nameof(CalendarRecurrenceExcept)] = "[one]except {count} date[other]except {count} dates",
        }) defaults.Add(entry.Key, entry.Value);
    }
}
