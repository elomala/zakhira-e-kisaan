export default function PageHeader({ step, label, title, urdu, subtitle }) {
  return (
    <div className="mb-6">
      <div className="flex items-center gap-2 mb-2">
        <span className="w-7 h-7 rounded-full bg-brand-700 text-white text-xs font-bold grid place-items-center">
          {step}
        </span>
        <span className="text-xs font-bold tracking-wide text-brand-700 uppercase">{label}</span>
      </div>
      <h1 className="text-2xl font-bold text-gray-900">
        {title} <span className="font-urdu text-brand-700 text-xl mr-1">{urdu}</span>
      </h1>
      {subtitle && <p className="text-gray-500 mt-1">{subtitle}</p>}
    </div>
  );
}