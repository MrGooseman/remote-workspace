import { Info } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import SoftwareDownloads from '@/components/SoftwareDownloads'

export default function UserSettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Настройки" title="Программы для подключения"
        description="Официальные установщики, проверенные администратором и раздаваемые с этого сервера." />

      <SoftwareDownloads />

      <div className="flex gap-3 rounded-2xl border border-brand-100 bg-brand-50/70 p-4">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
        <div className="space-y-1 text-xs leading-relaxed text-brand-900/80">
          <p><strong>1. Radmin VPN:</strong> установите и войдите в ту же виртуальную сеть, что и сервер (адрес сервера: <code className="rounded bg-white/70 px-1 py-0.5 font-mono">26.8.80.0</code>).</p>
          <p><strong>2. TightVNC:</strong> установите на удалённый ПК при использовании режима тени; разрешите подключение с адреса сервера на порт 5900 и задайте пароль VNC в настройках компьютера в админке.</p>
          <p><strong>3. Для RDP</strong> (Windows 10/11 Pro, Server) дополнительные программы не нужны — порт 3389 открывается на целевом ПК.</p>
        </div>
      </div>
    </div>
  )
}
