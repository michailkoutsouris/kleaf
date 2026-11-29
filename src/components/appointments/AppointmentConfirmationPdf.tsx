// The appointment confirmation as a PDF, built in the window with the app's
// @react-pdf/renderer machinery (as the invoice and report PDFs are). Noto
// Sans is embedded, so Latin, Greek and Cyrillic names render.
import { Document, Font, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import type { AppointmentConfirmation } from "@/lib/appointment-confirmation";

Font.register({
  family: "Noto Sans",
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf", fontWeight: 400 },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

const styles = StyleSheet.create({
  page: { padding: 48, fontFamily: "Noto Sans", fontSize: 11, color: "#171717" },
  business: { fontSize: 12, fontWeight: 700, marginBottom: 24 },
  title: { fontSize: 18, fontWeight: 700, marginBottom: 16 },
  paragraph: { marginBottom: 10 },
  details: { marginTop: 8, padding: 12, backgroundColor: "#f5f5f5", borderRadius: 4 },
  row: { flexDirection: "row", marginBottom: 4 },
  label: { width: 140, color: "#737373" },
  value: { flex: 1, fontWeight: 700 },
});

export function AppointmentConfirmationDocument({ confirmation }: { confirmation: AppointmentConfirmation }) {
  return (
    <Document title={confirmation.title}>
      <Page size="A4" style={styles.page}>
        {confirmation.business ? <Text style={styles.business}>{confirmation.business}</Text> : null}
        <Text style={styles.title}>{confirmation.title}</Text>
        {confirmation.greeting ? <Text style={styles.paragraph}>{confirmation.greeting}</Text> : null}
        <Text style={styles.paragraph}>{confirmation.message}</Text>
        <View style={styles.details}>
          {confirmation.details.map(([label, value]) => (
            <View key={label} style={styles.row}>
              <Text style={styles.label}>{label}</Text>
              <Text style={styles.value}>{value}</Text>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  );
}

export const renderAppointmentConfirmationPdf = (confirmation: AppointmentConfirmation): Promise<Blob> =>
  pdf(<AppointmentConfirmationDocument confirmation={confirmation} />).toBlob();
