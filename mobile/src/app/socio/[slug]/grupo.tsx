import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { brand, display } from "../../../brand";
import { useMemberGroup } from "../../../member/useMemberGroup";
import { Card, Eyebrow, Hero, Row, Screen, s as ui } from "../../../member/ui";
import { ErrorBanner, OfflineBanner, Loading } from "../../../member/parts";

const RULE_COLOR: Record<string, string> = {
  fees: "#2E7D4F",
  agasajo: "#9A6FC0",
  adminFee: "#0F8FA6",
  loans: "#2F5FA8",
  failedMonths: "#C2412D",
};
const AVATAR = ["#2E7D4F", "#2F5FA8", "#9A6FC0", "#B8892B", "#0F8FA6", "#A3466E"];

function initials(name: string) {
  // «Apellidos - Nombres»: una inicial del primer apellido y una del primer nombre.
  const [last = "", first = ""] = name.split(" - ");
  return `${last.trim()[0] ?? ""}${first.trim()[0] ?? ""}`.toUpperCase();
}

// Grupo: las reglas del grupo en palabras simples y quiénes son los socios (sin datos personales).
export default function MemberGroupInfo() {
  const { data, savedAt, error, refreshing, refresh } = useMemberGroup();
  if (!data) return <Loading error={error} onRetry={refresh} />;
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <ErrorBanner text={error} />
      <OfflineBanner savedAt={savedAt} />
      <Hero>
        <Eyebrow light>Ciclo {data.group.cycleYear} · enero a diciembre</Eyebrow>
        <Text style={st.name}>{data.group.name}</Text>
        <Text style={ui.heroText}>{data.group.memberCount} socios</Text>
      </Hero>
      {data.rules.length ? (
        <Card>
          <Eyebrow>Reglas del grupo · ciclo {data.group.cycleYear}</Eyebrow>
          {data.rules.map((rule) => (
            <Row key={rule.key} style={{ alignItems: "flex-start", gap: 12 }}>
              <View style={[st.badge, { backgroundColor: RULE_COLOR[rule.key] ?? brand.forest }]}>
                <Text style={st.badgeText} numberOfLines={1} adjustsFontSizeToFit>{rule.badge}</Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[ui.label, { fontWeight: "800" }]}>{rule.title}</Text>
                <Text style={ui.text}>{rule.text}</Text>
              </View>
            </Row>
          ))}
        </Card>
      ) : null}
      <Card>
        <Eyebrow>Socios del grupo</Eyebrow>
        {data.roster.map((member, index) => (
          <Row key={member.id} style={{ gap: 12 }}>
            <View style={[st.avatar, { backgroundColor: AVATAR[index % AVATAR.length] }]}>
              <Text style={st.avatarText}>{initials(member.name)}</Text>
            </View>
            <View style={{ flex: 1, gap: 4, alignItems: "flex-start" }}>
              <Text style={ui.label}>{member.name}</Text>
              {member.status !== "active" ? (
                <View style={st.statusPill}>
                  <Text style={st.status}>{member.status === "suspended" ? "Suspendido" : "Retirado"}</Text>
                </View>
              ) : null}
            </View>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  name: { fontFamily: display, fontSize: 28, color: "#FFFFFF" },
  badge: { minWidth: 52, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  badgeText: { fontFamily: display, color: "#FFFFFF", fontSize: 16 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  statusPill: { backgroundColor: "#FDECEA", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  status: { fontSize: 12, color: "#B42318", fontWeight: "700" },
});
