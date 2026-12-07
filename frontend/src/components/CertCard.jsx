import { Link } from "react-router-dom";
import { Accessibility, Award, ClipboardCheck, BadgeCheck, CalendarCheck, ClipboardList, FileText, GraduationCap, PenLine, ScrollText } from "lucide-react";

/*
| The card used for official documents everywhere (students, advisors, the Coordinator and the Administrator):
| a small certificate with a seal that suits the document, a ribbon for its state and a few facts.
| Each kind of document has its own icon and colour so a student can tell them apart at a glance.
*/

export const DOC_LOOK = {
  "enrollment-certificate": { icon: GraduationCap, color: "#b08a5a" },
  "registration-certificate": { icon: ClipboardList, color: "#2f7d6d" },
  "good-standing-certificate": { icon: BadgeCheck, color: "#1f7a49" },
  "official-transcript": { icon: ScrollText, color: "#6b1f2a" },
  "expected-graduation-letter": { icon: CalendarCheck, color: "#3a5a9b" },
  "recommendation-letter": { icon: PenLine, color: "#7b4aa0" },
  accommodation: { icon: Accessibility, color: "#2a7f9e" },
  exam: { icon: ClipboardCheck, color: "#b07a14" },
};
const FALLBACK = { icon: FileText, color: "#8a7a6a" };

export function docLook(typeKey) {
  return DOC_LOOK[typeKey] ?? FALLBACK;
}

// facts: [{ icon, text }] shown as small chips; ribbon: { label, tone: ok | wait | bad }
export function CertCard({ to, typeKey, title, kicker = "German University in Cairo", lines = [], facts = [], equalFacts = false, ribbon, state = "", foot, children, label }) {
  const { icon: Icon = Award, color } = docLook(typeKey);
  const body = (
    <>
      {ribbon && <span className={`dc-cert-ribbon ${ribbon.tone}`}>{ribbon.label}</span>}
      <span className="dc-cert-seal" aria-hidden="true">
        <Icon size={22} />
      </span>
      <small className="dc-cert-kicker">{kicker}</small>
      <strong className="dc-cert-title">{title}</strong>
      {lines.filter(Boolean).map((line, i) => (
        <span key={i} className="dc-cert-line">
          {line}
        </span>
      ))}
      {facts.length > 0 && (
        <span className={`dc-cert-facts${equalFacts ? " equal" : ""}`}>
          {facts.map(({ icon: FactIcon, text, tone }) => (
            <span key={text} className={tone ? `t-${tone}` : undefined}>
              <FactIcon size={13} aria-hidden="true" /> {text}
            </span>
          ))}
        </span>
      )}
      {children}
      {foot && <span className="dc-cert-foot">{foot}</span>}
    </>
  );
  const className = `dc-cert ${state}`;
  const style = { "--seal": color };
  return to ? (
    <Link to={to} className={className} style={style} aria-label={label ?? title}>
      {body}
    </Link>
  ) : (
    <article className={className} style={style} aria-label={label ?? title}>
      {body}
    </article>
  );
}
