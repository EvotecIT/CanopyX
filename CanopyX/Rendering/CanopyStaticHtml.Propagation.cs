using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>
    /// Renders a script-free propagation table with the state summary and counts, followed by each replica's name, state,
    /// first and last sighting in UTC, delay and note. Replicas with a group show under its heading.
    /// </summary>
    /// <param name="view">The propagation view.</param>
    /// <param name="options">Caption, row limit, theme, culture, stylesheet and link to the full report.</param>
    /// <returns>The fallback table.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="view"/> is null.</exception>
    /// <exception cref="InvalidOperationException">The view is not valid.</exception>
    public static string RenderPropagation(CanopyPropagation view, CanopyStaticHtmlOptions? options = null) {
        if (view == null) throw new ArgumentNullException(nameof(view));
        view.Validate();
        var parentLabels = view.Labels;
        var snapshot = view.TimeSlider?.SelectedSnapshot;
        if (snapshot != null) view = snapshot.View;
        var settings = options ?? new CanopyStaticHtmlOptions();
        var styles = new CanopyStaticStyles(settings);
        var labels = view.Labels ?? parentLabels ?? new CanopyLabels();
        var start = view.Start ?? view.Witnesses.Min(witness => witness.FirstSeen);
        var html = new StringBuilder(512 + view.Witnesses.Count * 300);
        html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\"").Append(ChangeStyle(settings, styles.Table + CanopyStaticStyles.PrintColors)).Append('>');
        var caption = settings.Caption ?? view.Label;
        if (caption.Length != 0 || snapshot != null) {
            html.Append("<caption").Append(ChangeStyle(settings, styles.Caption)).Append('>').Append(Encode(caption));
            if (snapshot != null) {
                var at = snapshot.At.UtcDateTime.ToString("O", CultureInfo.InvariantCulture);
                if (caption.Length != 0) html.Append("<br>");
                html.Append("<span").Append(ChangeStyle(settings, styles.MutedText + "font-weight:400;")).Append('>');
                if (snapshot.Label != null) html.Append(Encode(snapshot.Label)).Append(" · ");
                html.Append("<time datetime=\"").Append(Encode(at)).Append("\">").Append(Encode(CanopyChangeFormat.HumanTime(snapshot.At, labels, settings.Culture))).Append("</time></span>");
            }
            html.Append("</caption>");
        }
        AppendPropagationHead(html, view, styles, labels, settings);

        var groups = new List<(string? Group, List<CanopyPropagationWitness> Members)>();
        foreach (var witness in view.Witnesses) {
            var at = groups.FindIndex(group => group.Group == witness.Group);
            if (at < 0) groups.Add((witness.Group, new List<CanopyPropagationWitness> { witness })); else groups[at].Members.Add(witness);
        }

        var shown = 0;
        foreach (var (group, members) in groups) {
            if (shown >= settings.MaxRows) break;
            html.Append("<tbody>");
            if (group != null) {
                var count = CanopyPlural.Pick(view.GroupCount ?? "{count}", members.Count, settings.Culture).Replace("{count}", members.Count.ToString("N0", settings.Culture));
                html.Append("<tr><th scope=\"rowgroup\" colspan=\"4\"").Append(ChangeStyle(settings, styles.GroupHeading)).Append('>').Append(Encode(group))
                    .Append(" <span").Append(ChangeStyle(settings, styles.MutedText)).Append(">· ").Append(Encode(count)).Append("</span></th></tr>");
            }
            foreach (var witness in members) {
                if (shown >= settings.MaxRows) break;
                shown++;
                AppendWitness(html, witness, start, styles, labels, settings);
            }
            html.Append("</tbody>");
        }

        if (shown < view.Witnesses.Count) {
            html.Append("<tbody>");
            AppendChangeOverflow(html, shown, view.Witnesses.Count, 4, settings, styles, labels);
            html.Append("</tbody>");
        }
        return html.Append("</table>").ToString();
    }

    private static void AppendPropagationHead(StringBuilder html, CanopyPropagation view, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings) {
        var overall = CanopyChangeFormat.State(view.OverallState, labels);
        var converged = view.Witnesses.Count(witness => witness.State == CanopyPropagationState.Converged);
        var summary = view.Summary ?? labels.ChangeProgress.Replace("{converged}", converged.ToString("N0", settings.Culture)).Replace("{total}", view.Witnesses.Count.ToString("N0", settings.Culture));
        html.Append("<thead><tr><td colspan=\"4\"").Append(ChangeStyle(settings, styles.Note + "font-size:13px;")).Append("><span")
            .Append(ChangeStyle(settings, StateStyle(view.OverallState, overall.Tone, styles) + "padding:1px 6px;border-radius:3px;")).Append('>')
            .Append(overall.Symbol).Append(' ').Append(Encode(overall.Label)).Append("</span> ").Append(Encode(summary));
        html.Append("<div aria-label=\"").Append(Encode(labels.ChangeState)).Append("\" role=\"list\">");
        foreach (var kind in new[] { CanopyPropagationState.Converged, CanopyPropagationState.Propagating, CanopyPropagationState.Fault, CanopyPropagationState.Unknown }) {
            var count = view.Witnesses.Count(witness => witness.State == kind);
            if (count == 0) continue;
            var state = CanopyChangeFormat.State(kind, labels);
            html.Append("<span role=\"listitem\"").Append(ChangeStyle(settings, "display:inline-block;margin-right:8px;")).Append("><span")
                .Append(ChangeStyle(settings, StateStyle(kind, state.Tone, styles))).Append('>').Append(state.Symbol).Append(' ')
                .Append(Encode(state.Label)).Append("</span> ").Append(count.ToString("N0", settings.Culture)).Append("</span> ");
        }
        html.Append("</div></td></tr><tr>");
        foreach (var title in new[] { view.Title ?? labels.ChangeReplica, labels.ChangeState, labels.ChangeFirstSeen, labels.ChangeLastSeen })
            html.Append("<th scope=\"col\"").Append(ChangeStyle(settings, styles.Header)).Append('>').Append(Encode(title)).Append("</th>");
        html.Append("</tr></thead>");
    }

    private static void AppendWitness(StringBuilder html, CanopyPropagationWitness witness, DateTimeOffset? start, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings) {
        var state = CanopyChangeFormat.State(witness.State, labels);
        var muted = ChangeStyle(settings, styles.MutedText);
        var timeCell = ChangeStyle(settings, styles.Cell + "white-space:nowrap;");
        html.Append("<tr><th scope=\"row\"").Append(ChangeStyle(settings, styles.Cell + "text-align:left;font-weight:600;")).Append('>').Append(Encode(witness.Label));
        if (witness.Source) html.Append(" <span").Append(ChangeStyle(settings, styles.Badge(Tone.Neutral))).Append('>').Append(Encode(labels.ChangeSource)).Append("</span>");
        if (witness.Secondary != null) html.Append("<br><span").Append(muted).Append('>').Append(Encode(witness.Secondary)).Append("</span>");
        html.Append("</th><td").Append(ChangeStyle(settings, styles.Cell + StateStyle(witness.State, state.Tone, styles) + "white-space:nowrap;")).Append('>')
            .Append(state.Symbol).Append(' ').Append(Encode(state.Label));
        if (witness.Note != null) html.Append("<br><span").Append(muted).Append('>').Append(Encode(witness.Note)).Append("</span>");
        html.Append("</td><td").Append(timeCell).Append('>');
        if (witness.FirstSeen.HasValue) {
            html.Append(Encode(CanopyChangeFormat.HumanTime(witness.FirstSeen.Value, labels, settings.Culture)));
            if (start.HasValue && !witness.Source) html.Append(" <span").Append(muted).Append('>')
                .Append(Encode(labels.ChangeDelay.Replace("{duration}", CanopyChangeFormat.Duration(witness.FirstSeen.Value - start.Value, labels, settings.Culture)))).Append("</span>");
        } else {
            html.Append("<span").Append(muted).Append('>').Append(Encode(labels.ChangeNotSeen)).Append("</span>");
        }

        html.Append("</td><td").Append(timeCell).Append('>');
        if (witness.LastSeen.HasValue) html.Append(Encode(CanopyChangeFormat.HumanTime(witness.LastSeen.Value, labels, settings.Culture)));
        html.Append("</td></tr>");
    }

    private static string StateStyle(CanopyPropagationState state, Tone tone, CanopyStaticStyles styles) =>
        styles.StateText(tone, state == CanopyPropagationState.Fault || state == CanopyPropagationState.Propagating);
}
