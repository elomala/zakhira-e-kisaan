import PageHeader from "../components/PageHeader";

export default function Placeholder({ step, label, title, urdu }) {
  return (
    <PageHeader step={step} label={label} title={title} urdu={urdu} subtitle="Coming soon." />
  );
}