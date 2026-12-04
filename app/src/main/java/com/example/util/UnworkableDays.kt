package com.example.util

import com.example.data.model.DailyHourlyWeather
import com.example.data.model.PendingDocument
import com.example.data.model.Project
import com.example.data.model.UnworkableDeclaration
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * A month's unworkable days: the weather log (more than 4 of the 8 AM–4 PM hours Rainy or Stormy) against the days the
 * contractor declared, by letter or only by telling the engineer, for rain or heat index, with the approved bar
 * chart's planned work on them. The website's unworkableMonth (web/logic.js) gives the same figures and words.
 */
object UnworkableDays {

    /** Why a day was declared. Only rain can be checked against the weather log, which has no heat index. */
    enum class Reason(val label: String) { RAIN("Rain"), HEAT("Heat index") }

    data class Day(val date: LocalDate, val reason: Reason)

    /** Some days, their planned work (% of the project; null without a chart) and their share of the contract time (%). */
    data class Row(val dates: List<LocalDate>, val pct: Double?, val time: Double?) {
        val days: Int get() = dates.size
    }

    /** The work (% of the project) the bar chart plans for one day, by item. */
    data class Planned(val total: Double, val items: Map<String, Double>)

    data class Month(
        val logged: Int, val log: Row, val declared: Row, val rain: Row, val heat: Row, val notDeclared: Row, val disputed: Row,
        /** The planned work on the days not declared, by item, only those above 0. */
        val items: List<Pair<String, Double>>,
        val duration: Int, val note: String?, val flag: Boolean
    )

    private val MONTH_LABEL = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.US)
    private val DAY = DateTimeFormatter.ofPattern("MMM d", Locale.US)
    fun monthLabel(month: YearMonth): String = month.format(MONTH_LABEL)
    fun dayList(dates: List<LocalDate>): String = dates.joinToString(", ") { it.format(DAY) }
    fun pct2(v: Double): String = String.format(Locale.US, "%.2f%%", Math.round(v * 100) / 100.0)

    /** The month's declaration, the last saved; null with none. */
    fun declarationOf(records: List<UnworkableDeclaration>, month: YearMonth): UnworkableDeclaration? =
        records.filter { it.month == month.toString() }.maxByOrNull { it.updatedAt }

    /** A declaration's days, sorted, each date once; none when unreadable. */
    fun days(json: String): List<Day> = runCatching {
        val arr = JSONArray(json)
        (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val date = runCatching { LocalDate.parse(o.optString("date")) }.getOrNull()
            val reason = runCatching { Reason.valueOf(o.optString("reason")) }.getOrNull()
            if (date != null && reason != null) Day(date, reason) else null
        }.distinctBy { it.date }.sortedBy { it.date }
    }.getOrDefault(emptyList())

    fun daysJson(days: List<Day>): String =
        JSONArray(days.map { JSONObject().put("date", it.date.toString()).put("reason", it.reason.name) }).toString()

    /** The day's planned work: each item's planned work to the end of the day less the day before, as planOn counts it. */
    fun plannedOn(project: Project, documents: List<PendingDocument>, date: LocalDate): Planned? {
        val today = BarChart.planOn(project, documents, date) ?: return null
        val before = BarChart.planOn(project, documents, date.minusDays(1))
        // shortcut: on the day a revised chart takes effect an item's work is its jump between the two versions, never below 0.
        val items = today.itemPcts.mapValues { (name, p) -> maxOf(0.0, p - (before?.itemPcts?.get(name) ?: 0.0)) }
        return Planned(items.values.sum(), items)
    }

    fun month(project: Project, documents: List<PendingDocument>, weather: List<DailyHourlyWeather>, declaration: UnworkableDeclaration?, month: YearMonth): Month {
        val byDay = LinkedHashMap<LocalDate, DailyHourlyWeather>()
        for (w in weather) {
            val d = runCatching { LocalDate.parse(w.date.trim()) }.getOrNull() ?: continue
            if (YearMonth.from(d) == month) byDay.putIfAbsent(d, w)
        }
        val log = byDay.filterValues { BlueBookForms.unworkable(it) }.keys.sorted()
        val days = days(declaration?.declaredDaysJson ?: "[]").filter { YearMonth.from(it.date) == month }
        val declared = days.map { it.date }
        val rain = days.filter { it.reason == Reason.RAIN }.map { it.date }
        val heat = days.filter { it.reason == Reason.HEAT }.map { it.date }
        // A heat index day is not in the weather log, so only a rain day the log calls workable is disputed.
        val notDeclared = log.filter { it !in declared }
        val disputed = rain.filter { it !in log }
        val planned = (log + declared).associateWith { plannedOn(project, documents, it) }
        val chart = planned.values.all { it != null } && BarChart.planOn(project, documents, month.atDay(1)) != null
        val duration = project.contractDurationDays + ProjectSchedule.addedDays(documents)
        fun row(dates: List<LocalDate>) = Row(
            dates, if (chart) dates.sumOf { planned.getValue(it)!!.total } else null,
            if (duration > 0) dates.size.toDouble() / duration * 100 else null
        )
        val items = LinkedHashMap<String, Double>()
        if (chart) for (d in notDeclared) for ((name, p) in planned.getValue(d)!!.items) items[name] = (items[name] ?: 0.0) + p
        val r = Month(byDay.size, row(log), row(declared), row(rain), row(heat), row(notDeclared), row(disputed),
            items.filter { it.value > 0 }.toList(), duration, null, notDeclared.isNotEmpty() || disputed.isNotEmpty())
        fun carrying(x: Row) = x.pct?.let { ", carrying ${pct2(it)} of planned work" }.orEmpty()
        val name = monthLabel(month)
        val note = when {
            declared.isEmpty() && log.isNotEmpty() ->
                "The contractor declared no unworkable days for $name, although the weather log shows ${log.size} (${dayList(log)})${carrying(r.log)}."
            declared.isNotEmpty() -> {
                val why = if (rain.isNotEmpty() && heat.isNotEmpty()) " (${rain.size} for rain, ${heat.size} for heat index)" else if (heat.isNotEmpty()) " for heat index" else ""
                "The contractor declared ${declared.size} unworkable day${if (declared.size == 1) "" else "s"} for $name$why." +
                    (if (notDeclared.isNotEmpty()) " Unworkable in the weather log but not declared: ${dayList(notDeclared)}${carrying(r.notDeclared)}." else "") +
                    (if (disputed.isNotEmpty()) " Declared for rain but not unworkable in the weather log: ${dayList(disputed)}." else "") +
                    (if (heat.isNotEmpty()) " The weather log does not record the heat index, so ${dayList(heat)} cannot be checked against it." else "") +
                    (if (notDeclared.isEmpty() && disputed.isEmpty() && rain.isNotEmpty()) " The rain days match the weather log." else "")
            }
            else -> null
        }
        return r.copy(note = note)
    }

    /** "Nov 3 (rain), Nov 9 (heat index)". */
    fun declaredList(days: List<Day>): String = days.joinToString(", ") { "${it.date.format(DAY)} (${it.reason.label.lowercase(Locale.US)})" }

    /** The "Unworkable Days" audit entry: details, old value, new value; the old one is blank when the days did not change. */
    fun audit(month: YearMonth, days: List<Day>, notice: String, old: UnworkableDeclaration?): Triple<String, String, String> {
        val now = if (days.isEmpty()) "none" else declaredList(days)
        val was = old?.let { declaredList(days(it.declaredDaysJson)).ifEmpty { "none" } }?.takeIf { it != now }.orEmpty()
        return Triple("Contractor's declared unworkable days for ${monthLabel(month)}: $now" + if (notice.isNotEmpty()) ". Notice: $notice" else "", was, now)
    }
}
