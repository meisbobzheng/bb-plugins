import type { NetLink, NetNode, Network } from "./types.js";

const group = (id: string, label: string, sub: string, summary: string, arrange: NetNode["arrange"]): NetNode => ({ id, label, sub, kind: "group", summary, spec: "", arrange });
const nf = (id: string, label: string, sub: string, summary: string, spec = "", kind: NetNode["kind"] = "nf"): NetNode => ({ id, label, sub, kind, summary, spec });

const NODES: NetNode[] = [
  nf("ue", "UE", "Device + USIM", "The phone or modem with its USIM. It runs NAS towards the core, RRC towards the radio, and SIP towards IMS.", "", "ue"),

  group("ran", "RAN", "Radio access", "The radio access network: eNodeBs for LTE and gNodeBs for NR.", { col: ["enb", "gnb"], justify: "spread" }),
  nf("enb", "eNodeB", "LTE base station", "Terminates LTE-Uu radio and RRC, and connects to the EPC over S1-MME for control and S1-U for user traffic.", "", "ran"),
  nf("gnb", "gNodeB", "NR base station", "Terminates NR-Uu radio and RRC, and connects to the 5GC over N2 for control and N3 for user traffic.", "", "ran"),

  group("core", "Packet Core", "EPC + 5GC", "The 4G and 5G packet cores side by side, with N26 between the MME and AMF for interworking, and the charging system they share.", {
    row: [{ col: ["epc", "fivegc"] }, "charging"],
  }),

  group("epc", "EPC", "4G core with CUPS", "The Evolved Packet Core, with control and user plane separated: SGW-C and PGW-C program SGW-U and PGW-U over PFCP.", {
    col: [
      { lane: "control", items: { row: [{ col: ["mme", "hss"] }, "sgwc", { col: ["pgwc", "pcrf"] }] } },
      { lane: "user", items: { row: ["sgwu", "pgwu"] } },
    ],
  }),
  nf("mme", "MME", "Mobility Management Entity", "Terminates NAS EMM/ESM, authenticates the UE against the HSS, tracks and pages idle UEs, and selects the SGW and PGW."),
  nf("hss", "HSS", "Home Subscriber Server", "Subscriber profiles and authentication vectors for EPS and IMS. Often deployed together with the UDM as HSS+UDM.", "", "store"),
  nf("pcrf", "PCRF", "Policy and Charging Rules Function", "Decides QoS and charging rules for each session and pushes them to the PGW-C over Gx; IMS asks it for voice bearers over Rx."),
  nf("sgwc", "SGW-C", "Serving Gateway control", "Control half of the serving gateway. Handles S11 from the MME and programs the SGW-U over Sxa."),
  nf("pgwc", "PGW-C", "PDN Gateway control", "Control half of the PDN gateway. Allocates the UE IP, applies PCC rules from Gx, asks charging for quota, and programs the PGW-U over Sxb."),
  nf("sgwu", "SGW-U", "Serving Gateway user plane", "Anchors user traffic between eNodeBs and buffers downlink data for idle UEs."),
  nf("pgwu", "PGW-U", "PDN Gateway user plane", "The user-plane exit to packet data networks over SGi. Enforces gating, QoS, and usage reporting."),

  group("fivegc", "5GC", "5G core, service-based", "The 5G Core. Control-plane NFs talk over the service-based interface (HTTP/2), and the SMF programs the UPF over N4.", {
    col: [
      { lane: "control", items: { bus: [["nssf", "nrf", "nef", "udr", "udm", "pcf"], ["amf", "ausf", "smsf", "smf"]] } },
      { lane: "user", items: { row: ["upf"], justify: "end" } },
    ],
  }),
  nf("amf", "AMF", "Access and Mobility Management", "Terminates N1 NAS and N2, runs registration, connection and mobility management, and relays SM and SMS messages."),
  nf("smf", "SMF", "Session Management Function", "Sets up PDU sessions, allocates the UE IP, selects and programs the UPF over N4, and applies policy from the PCF."),
  nf("ausf", "AUSF", "Authentication Server Function", "Runs 5G AKA and EAP-AKA' with the UE, using vectors from the UDM."),
  nf("udm", "UDM", "Unified Data Management", "Front end for subscription data: generates authentication vectors, de-conceals SUCI, and keeps the serving AMF and SMF registrations."),
  nf("udr", "UDR", "Unified Data Repository", "The database behind the UDM, PCF, and NEF.", "", "store"),
  nf("pcf", "PCF", "Policy Control Function", "Access, mobility, and session policy. IMS asks it for voice QoS over N5."),
  nf("nrf", "NRF", "NF Repository Function", "Service registry. NFs register their profiles and discover each other through it."),
  nf("nssf", "NSSF", "Network Slice Selection", "Picks the allowed network slices (S-NSSAI) and the AMF set to serve them."),
  nf("nef", "NEF", "Network Exposure Function", "Exposes network capabilities and events to applications outside the core."),
  nf("smsf", "SMSF", "SMS Function", "Handles SMS over NAS for 5G: the AMF relays SMS to it over N20, and it forwards to the SMSC."),
  nf("upf", "UPF", "User Plane Function", "Forwards user traffic between the gNodeB (N3) and data networks (N6), under rules the SMF installs over N4."),

  group("charging", "Charging", "Online and offline", "Converged charging: the OCS grants quota in real time, the OFCS collects records for billing, and the CHF does both for 5G.", { col: ["ocs", "chf", "ofcs"] }),
  nf("ocs", "OCS", "Online Charging System", "Grants and tracks credit in real time over Gy (Diameter Credit-Control)."),
  nf("chf", "CHF", "Charging Function", "The 5G converged charging function. The SMF reports usage and asks for quota over N40 (Nchf)."),
  nf("ofcs", "OFCS", "Offline Charging System", "Collects charging data records (CDRs) and hands them to billing over Bx."),

  group("ims", "IMS", "IP Multimedia Subsystem", "SIP-based voice, video, and messaging. The UE reaches the P-CSCF over its IMS PDN connection.", {
    row: ["imscore", { col: ["imsas", "imsmedia"] }],
  }),
  group("imscore", "IMS Core", "Call session control", "The three CSCFs: proxy at the edge, interrogating at the home entry, serving as the registrar and session controller.", {
    row: ["pcscf", { col: ["icscf", "scscf"] }],
  }),
  nf("pcscf", "P-CSCF", "Proxy CSCF", "The UE's first SIP hop. Holds the IPsec security association and asks the PCRF or PCF for voice bearers."),
  nf("icscf", "I-CSCF", "Interrogating CSCF", "The entry point to the home IMS. Asks the HSS which S-CSCF should serve the user."),
  nf("scscf", "S-CSCF", "Serving CSCF", "The SIP registrar and session controller. Authenticates the user with the HSS and runs initial filter criteria towards application servers."),
  group("imsas", "Application servers", "Services on ISC", "Application servers the S-CSCF invokes from the user's filter criteria.", { col: ["tas", "ipsmgw"] }),
  nf("tas", "MMTel AS", "Telephony Application Server", "Supplementary services for VoLTE and VoNR: forwarding, barring, conferencing."),
  nf("ipsmgw", "IP-SM-GW", "IP Short Message Gateway", "Interworks SMS over IP (SIP MESSAGE) with the SMSC."),
  group("imsmedia", "Media and breakout", "MRF, BGCF, MGCF, MGW", "Media resources and breakout to circuit-switched networks.", { col: ["mrf", "bgcf", "mgcf", "mgw"] }),
  nf("mrf", "MRF", "Media Resource Function", "Announcements, tones, and conference mixing."),
  nf("bgcf", "BGCF", "Breakout Gateway Control", "Chooses where a call leaves IMS towards the PSTN."),
  nf("mgcf", "MGCF", "Media Gateway Control", "Interworks SIP with ISUP or BICC towards the PSTN and controls the media gateway."),
  nf("mgw", "IMS-MGW", "Media Gateway", "Converts the call's RTP media to circuit-switched bearers towards the PSTN, under the MGCF's control."),

  group("messaging", "Messaging", "SMS and CS", "The SMS centre and the MSC used for SMS over SGs.", { col: ["smsc", "msc"] }),
  nf("smsc", "SMSC", "SMS-SC, SMS-GMSC, SMS-IWMSC", "Stores and forwards short messages. Its SMS-GMSC asks the HSS or UDM where to deliver, and its SMS-IWMSC takes mobile-originated messages."),
  nf("msc", "MSC/VLR", "Mobile Switching Centre", "The circuit-switched core node. LTE devices reach it over SGs for SMS and CS fallback."),

  group("bss", "BSS", "Business support", "A generic business support stack: customers, catalog, orders, provisioning into the network, rating and billing.", {
    row: [{ col: ["crm", "catalog"] }, { col: ["order", "billing"] }, { col: ["provisioning", "mediation"] }],
  }),
  nf("crm", "CRM", "Customer management", "Customers, accounts, and the subscriptions they buy."),
  nf("catalog", "Product catalog", "Plans and offers", "Plans, bundles, and the network services each one maps to."),
  nf("order", "Order management", "Order orchestration", "Breaks a customer order into provisioning, charging, and billing tasks and tracks them to completion."),
  nf("provisioning", "Provisioning", "Network activation", "Writes subscriber profiles into the HSS and UDR and creates balances in the OCS."),
  nf("billing", "Billing", "Rating and invoicing", "Rates usage, applies discounts, and produces invoices."),
  nf("mediation", "Mediation", "Usage collection", "Collects and normalises CDRs from offline charging before billing rates them."),

  group("interconnect", "Interconnect", "Roaming, partners, PSTN", "Edge proxies and the IPX that connect to roaming partners, and the PSTN.", { col: ["dea", "sepp", "ipx", "pstn"] }),
  nf("dea", "DEA", "Diameter Edge Agent", "Proxies Diameter (S6a, Gy, Cx) to and from roaming partners."),
  nf("sepp", "SEPP", "Security Edge Protection Proxy", "Protects 5G SBI signalling between operators over N32."),
  nf("ipx", "IPX", "Roaming exchange", "The inter-operator network that carries roaming signalling and traffic to partner networks.", "", "external"),

  nf("pstn", "PSTN", "Circuit-switched networks", "Fixed and legacy mobile networks reached through the MGCF and media gateway.", "", "external"),

  nf("dn", "Internet", "Packet data network", "External data networks the UE reaches through the PGW-U (SGi) or UPF (N6).", "", "external"),
];

const link = (id: string, a: string, b: string, label: string, plane: NetLink["plane"], protocol: string, spec = "", via?: string[]): NetLink =>
  via === undefined ? { id, a, b, label, plane, protocol, spec } : { id, a, b, label, plane, protocol, spec, via };

const LINKS: NetLink[] = [
  link("lte-uu", "ue", "enb", "LTE-Uu", "user", "RRC / PDCP"),
  link("nr-uu", "ue", "gnb", "NR-Uu", "user", "RRC / PDCP"),
  link("nas-eps", "ue", "mme", "NAS", "control", "NAS EMM/ESM", "", ["enb"]),
  link("n1", "ue", "amf", "N1", "control", "NAS-MM / 5GSM", "", ["gnb"]),
  link("gm", "ue", "pcscf", "Gm", "control", "SIP", "", ["enb", "sgwu", "pgwu"]),
  link("x2", "enb", "gnb", "X2", "control", "X2AP"),

  link("s1-mme", "enb", "mme", "S1-MME", "control", "S1AP"),
  link("s1-u", "enb", "sgwu", "S1-U", "user", "GTP-U"),
  link("n2", "gnb", "amf", "N2", "control", "NGAP"),
  link("n3", "gnb", "upf", "N3", "user", "GTP-U"),

  link("s6a", "mme", "hss", "S6a", "control", "Diameter"),
  link("s11", "mme", "sgwc", "S11", "control", "GTPv2-C"),
  link("s5-c", "sgwc", "pgwc", "S5-C", "control", "GTPv2-C"),
  link("sxa", "sgwc", "sgwu", "Sxa", "control", "PFCP"),
  link("sxb", "pgwc", "pgwu", "Sxb", "control", "PFCP"),
  link("s5-u", "sgwu", "pgwu", "S5-U", "user", "GTP-U"),
  link("gx", "pgwc", "pcrf", "Gx", "control", "Diameter"),
  link("sgi", "pgwu", "dn", "SGi", "user", "IP"),
  link("sgi-ims", "pgwu", "pcscf", "SGi", "user", "IP"),
  link("n26", "mme", "amf", "N26", "control", "GTPv2-C"),
  link("sgs", "mme", "msc", "SGs", "control", "SGsAP"),
  link("sgd", "mme", "smsc", "SGd", "control", "Diameter"),

  link("n4", "smf", "upf", "N4", "control", "PFCP"),
  link("n6", "upf", "dn", "N6", "user", "IP"),
  link("n6-ims", "upf", "pcscf", "N6", "user", "IP"),
  link("n40", "smf", "chf", "N40", "control", "HTTP/2 SBI"),
  link("n5", "pcf", "pcscf", "N5", "control", "HTTP/2 SBI"),
  link("smsf-smsc", "smsf", "smsc", "SGd", "control", "Diameter"),

  link("gy", "pgwc", "ocs", "Gy", "control", "Diameter"),
  link("gz", "pgwc", "ofcs", "Gz", "control", "Diameter / GTP'"),
  link("bx", "ofcs", "mediation", "Bx", "data", "File transfer"),
  link("chf-cdr", "chf", "mediation", "Bx", "data", "File transfer"),

  link("rx", "pcscf", "pcrf", "Rx", "control", "Diameter"),
  link("mw-pi", "pcscf", "icscf", "Mw", "control", "SIP"),
  link("mw-is", "icscf", "scscf", "Mw", "control", "SIP"),
  link("mw-ps", "pcscf", "scscf", "Mw", "control", "SIP"),
  link("cx-i", "icscf", "hss", "Cx", "control", "Diameter"),
  link("cx-s", "scscf", "hss", "Cx", "control", "Diameter"),
  link("isc-tas", "scscf", "tas", "ISC", "control", "SIP"),
  link("isc-ipsm", "scscf", "ipsmgw", "ISC", "control", "SIP"),
  link("sh", "tas", "hss", "Sh", "control", "Diameter"),
  link("ipsm-smsc", "ipsmgw", "smsc", "E/Gd", "control", "MAP"),
  link("mr", "scscf", "mrf", "Mr", "control", "SIP"),
  link("mi", "scscf", "bgcf", "Mi", "control", "SIP"),
  link("mj", "bgcf", "mgcf", "Mj", "control", "SIP"),
  link("mn", "mgcf", "mgw", "Mn", "control", "H.248"),
  link("sgi-mgw", "pgwu", "mgw", "SGi", "user", "RTP"),
  link("pstn-sig", "mgcf", "pstn", "ISUP/BICC", "control", "ISUP / BICC"),
  link("pstn-media", "mgw", "pstn", "TDM", "user", "Circuit"),

  link("s6c", "smsc", "hss", "S6c", "control", "Diameter"),
  link("e-msc", "smsc", "msc", "E", "control", "MAP"),
  link("udm-smsc", "smsc", "udm", "S6c", "control", "Diameter"),

  link("s6a-roam", "mme", "dea", "S6a", "control", "Diameter"),
  link("dea-ipx", "dea", "ipx", "Diameter", "control", "Diameter"),
  link("sbi-sepp", "amf", "sepp", "SBI", "control", "HTTP/2 SBI"),
  link("n32", "sepp", "ipx", "N32", "control", "HTTP/2 SBI"),

  link("crm-order", "crm", "order", "Orders", "api", "REST"),
  link("order-catalog", "order", "catalog", "Offers", "api", "REST"),
  link("order-prov", "order", "provisioning", "Activate", "api", "REST"),
  link("order-billing", "order", "billing", "Account", "api", "REST"),
  link("prov-hss", "provisioning", "hss", "Provisioning", "api", "SOAP / REST"),
  link("prov-udr", "provisioning", "udr", "Provisioning", "api", "SOAP / REST"),
  link("prov-ocs", "provisioning", "ocs", "Balances", "api", "REST"),
  link("med-billing", "mediation", "billing", "Usage", "data", "Files"),
  link("billing-ocs", "billing", "ocs", "Balances", "api", "REST"),
  link("chf-ocs", "chf", "ocs", "Balances", "api", "REST"),
];

export const BUS_PROTOCOL = "HTTP/2 SBI";

export const NETWORK: Network = {
  root: { row: ["ue", "ran", { col: ["core", "bss"] }, { col: ["ims", "dn", "messaging", "interconnect"], justify: "spread" }] },
  nodes: NODES,
  links: LINKS,
};
