# Celular

[← Voltar ao README](../../README.md)

Acompanhe a Central e responda os agentes pelo navegador do celular, na mesma rede Wi-Fi.

Em **Configurações → Celular**, ligue o acesso, dê um nome ao dispositivo e escolha **Adicionar celular**.
Abra o QR code com a câmera no mesmo Wi-Fi. Cada dispositivo pode acompanhar a Central, ver o terminal do agente
e consultar o diff de uma entrega. Os QR codes de versões anteriores precisam ser gerados novamente.

Use os controles ao lado de cada dispositivo para permitir **Enviar mensagem**, **Aprovar entrega Git** ou
**Interromper agente**. A aprovação usa o commit exibido e as mesmas condições de revisão do desktop.
**Revogar acesso** encerra o acesso do dispositivo selecionado. O app escuta no endereço da rede local
pela porta 47821. Telas e mensagens usam HTTP, por isso use uma rede de confiança.
