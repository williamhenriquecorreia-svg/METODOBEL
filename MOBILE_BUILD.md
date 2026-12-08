# Guia de Empacotamento Mobile — Método B.E.L (Android & iOS via Capacitor)

Este documento descreve os passos exatos para transformar a aplicação web React + Vite do **Método B.E.L** em aplicativos nativos **Android** (`.apk` / `.aab` na Google Play) e **iOS** (`.ipa` na App Store) utilizando o **Capacitor**.

---

## 1. Pré-requisitos de Máquina
- **Node.js 20+** e `npm`
- **Para Android:** Android Studio (SDK 34+ e JDK 17)
- **Para iOS:** macOS com Xcode 15+ e CocoaPods (`sudo gem install cocoapods`)

---

## 2. Instalação do Capacitor na Raiz do Projeto
Execute na raiz do repositório (`package.json`):

```bash
npm install @capacitor/core
npm install -D @capacitor/cli
npm install @capacitor/android @capacitor/ios
```

---

## 3. Inicialização e Configuração do Projeto Nativo
Inicialize o Capacitor apontando para a pasta de build do Vite (`dist`):

```bash
npx cap init "Método B.E.L" "br.com.metodobel.app" --web-dir dist
```

Isso criará o arquivo `capacitor.config.ts`. Ajuste-o conforme abaixo para garantir navegação SPA, suporte a status bar escura (`zinc-950`) e links externos (WhatsApp):

```ts
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.com.metodobel.app',
  appName: 'Método B.E.L',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      backgroundColor: '#09090b',
      launchAutoHide: true,
    },
  },
};

export default config;
```

---

## 4. Build de Produção Web e Adição das Plataformas
Sempre gere o bundle otimizado do Vite antes de sincronizar os projetos nativos:

```bash
npm run build
npx cap add android
npx cap add ios
```

Sempre que atualizar o código React/TypeScript, execute apenas:

```bash
npm run build
npx cap sync
```

---

## 5. Abrir nos IDEs Nativos e Gerar Pacotes de Loja

### Android (Google Play / APK)
```bash
npx cap open android
```
1. Aguarde o Gradle sincronizar no Android Studio.
2. Em **Build > Generate Signed Bundle / APK**, escolha **Android App Bundle (.aab)** para publicação na Play Store ou **APK** para testes diretos.
3. No `AndroidManifest.xml`, confirme a permissão `android.permission.INTERNET` (já incluída por padrão) e queries para abertura de links `https://wa.me/` (WhatsApp).

### iOS (App Store / TestFlight)
```bash
npx cap open ios
```
1. No Xcode, selecione o target **App** e configure seu **Team / Signing Certificate** em *Signing & Capabilities*.
2. Confirme o `Bundle Identifier`: `br.com.metodobel.app`.
3. O projeto já conta com `viewport-fit=cover` e classes `.pb-safe` (`env(safe-area-inset-bottom)`) para respeitar a barra Home e o notch dos iPhones.
4. Use **Product > Archive** para enviar ao App Store Connect / TestFlight.

---

## 6. Recomendações de Plugins Nativos Opcionais
Caso deseje recursos nativos adicionais no futuro:
- Status Bar escura consistente (`@capacitor/status-bar`)
- Compartilhamento nativo de PDFs de contratos e listas de compras (`@capacitor/share`)
- Notificações push de vencimento de parcelas e confirmações de equipe (`@capacitor/push-notifications`)
