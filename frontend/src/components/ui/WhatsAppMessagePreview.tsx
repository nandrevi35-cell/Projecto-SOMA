interface WhatsAppMessagePreviewProps {
  message: string;
  className?: string;
}

/** Render WhatsApp emphasis as text nodes, without interpreting HTML. */
export default function WhatsAppMessagePreview({ message, className = '' }: WhatsAppMessagePreviewProps) {
  return (
    <div className={`whitespace-pre-wrap break-words font-sans ${className}`}>
      {message.split(/(\*[^*\n]+\*)/g).map((part, index) => (
        part.startsWith('*') && part.endsWith('*') && part.length > 2
          ? <strong key={index} className="font-semibold text-slate-950">{part.slice(1, -1)}</strong>
          : part
      ))}
    </div>
  );
}
