/*
| The bachelor-project catalogue: eight supervisors and twenty topics.
|
| The supervisors are made up (their e-mails end in @faculty.guc.edu.eg, which is not a real mailbox), so no real
| member of staff is named. The required courses are real course codes from the course catalogue, which the
| eligibility rule of a topic checks against a student's grades. seed.js adds whatever is missing and never
| edits what is already there.
*/

export const SUPERVISORS = [
  { key: "mansour", title: "Prof.", fullName: "Hala Mansour", email: "hala.mansour@faculty.guc.edu.eg", department: "Computer Science and Engineering", researchAreas: ["Artificial Intelligence", "Data & Analytics"], officeHours: "Sun and Tue, 11:00 to 13:00", maxStudents: 6 },
  { key: "zaher", title: "Dr.", fullName: "Karim Zaher", email: "karim.zaher@faculty.guc.edu.eg", department: "Computer Science and Engineering", researchAreas: ["Cybersecurity", "Networks & Cloud"], officeHours: "Mon and Wed, 10:00 to 12:00", maxStudents: 5 },
  { key: "farouk", title: "Dr.", fullName: "Nadine Farouk", email: "nadine.farouk@faculty.guc.edu.eg", department: "Computer Science and Engineering", researchAreas: ["Embedded & IoT"], officeHours: "Tue and Thu, 12:00 to 14:00", maxStudents: 5 },
  { key: "elwy", title: "Dr.", fullName: "Tarek Elwy", email: "tarek.elwy@faculty.guc.edu.eg", department: "Digital Media Engineering and Technology", researchAreas: ["Media & Graphics"], officeHours: "Sun and Wed, 13:00 to 15:00", maxStudents: 6 },
  { key: "ragab", title: "Dr.", fullName: "Salma Ragab", email: "salma.ragab@faculty.guc.edu.eg", department: "Computer Science and Engineering", researchAreas: ["Software Engineering", "Data & Analytics"], officeHours: "Mon and Thu, 09:00 to 11:00", maxStudents: 6 },
  { key: "badawy", title: "Dr.", fullName: "Omar Badawy", email: "omar.badawy@faculty.guc.edu.eg", department: "Computer Science and Engineering", researchAreas: ["Networks & Cloud", "Embedded & IoT"], officeHours: "Tue and Wed, 14:00 to 16:00", maxStudents: 5 },
  { key: "sorour", title: "Dr.", fullName: "Yasmine Sorour", email: "yasmine.sorour@faculty.guc.edu.eg", department: "Computer Science and Engineering", researchAreas: ["Data & Analytics", "Artificial Intelligence"], officeHours: "Sun and Thu, 10:00 to 12:00", maxStudents: 5 },
  { key: "fathalla", title: "Prof.", fullName: "Amr Fathalla", email: "amr.fathalla@faculty.guc.edu.eg", department: "Digital Media Engineering and Technology", researchAreas: ["Media & Graphics", "Artificial Intelligence"], officeHours: "Mon and Wed, 12:00 to 14:00", maxStudents: 4 },
];

const CS = ["CS"];
const DMET = ["DMET"];
const BOTH = ["CS", "DMET"];

// tags[0] is the topic's main area. requiredCourses: [courseCode, minimum grade]
export const TOPICS = [
  // Artificial Intelligence
  { supervisor: "mansour", title: "Federated learning for hospital triage", tags: ["Artificial Intelligence", "Healthcare", "Privacy"], difficulty: "Advanced", capacity: 3, programs: CS, minGpa: 2.7, requiredCourses: [["CSEN 901", "B"], ["CSEN 703", "C"]],
    description: "Train a triage-priority model across several hospitals without moving any patient record out of its hospital. The student builds the federated training loop, measures how much accuracy is lost against a central model, and tests how well the setup resists a hospital sending bad updates." },
  { supervisor: "mansour", title: "Explainable grade-risk early warning", tags: ["Artificial Intelligence", "Education", "Explainability"], difficulty: "Intermediate", capacity: 2, programs: BOTH, minGpa: 2.3, requiredCourses: [["CSEN 901", "C"]],
    description: "Predict which first-year students are at risk of failing a course from their coursework marks, and explain each prediction in plain words an advisor can act on. The work compares simple interpretable models with a boosted model and evaluates the explanations with real advisors." },
  { supervisor: "sorour", title: "Detecting duplicate questions in a course forum", tags: ["Artificial Intelligence", "Natural Language", "Education"], difficulty: "Introductory", capacity: 2, programs: BOTH, minGpa: 2.0, requiredCourses: [["CSEN 901", "D"]],
    description: "Students post the same question many times. This project builds a retrieval system that finds near-duplicate questions in a course forum and suggests the existing answer. The student gathers a labelled sample, compares embedding methods, and measures how many answered questions it would have saved." },
  { supervisor: "fathalla", title: "Reinforcement learning for adaptive game difficulty", tags: ["Artificial Intelligence", "Games", "Media & Graphics"], difficulty: "Advanced", capacity: 2, programs: BOTH, minGpa: 2.8, requiredCourses: [["CSEN 901", "B"]],
    description: "Build a small game whose difficulty adjusts to the player in real time. A reinforcement-learning agent keeps the player in a flow zone by changing enemy behaviour, and a user study compares it with fixed difficulty levels on enjoyment and frustration." },

  // Cybersecurity
  { supervisor: "zaher", title: "Phishing detection from URL and page structure", tags: ["Cybersecurity", "Machine Learning", "Web"], difficulty: "Intermediate", capacity: 1, programs: CS, minGpa: 2.3, requiredCourses: [["CSEN 503", "C"]],
    description: "Detect phishing sites using the address itself and the structure of the page, without relying on blocklists. The student builds the feature extraction, trains and compares classifiers, and tests them against sites created after the training data was collected." },
  { supervisor: "zaher", title: "Secure firmware updates for low-power devices", tags: ["Cybersecurity", "Embedded & IoT", "Cryptography"], difficulty: "Advanced", capacity: 1, programs: CS, minGpa: 2.7, requiredCourses: [["CSEN 701", "B"], ["CSEN 602", "C"]],
    description: "Design and implement a firmware-update scheme that a small sensor can verify before installing: signed images, rollback protection and a safe recovery if the power fails mid-update. The result is evaluated on real hardware for memory use and update time." },
  { supervisor: "zaher", title: "Password manager audit toolkit", tags: ["Cybersecurity", "Software Engineering", "Usability"], difficulty: "Introductory", capacity: 2, programs: BOTH, minGpa: 2.0, requiredCourses: [["CSEN 603", "D"]],
    description: "Build a toolkit that checks how a password manager stores and shares secrets, and a usability study of how people actually set them up. The student writes a test plan, finds weaknesses, and reports how they would be fixed." },

  // Embedded & IoT
  { supervisor: "farouk", title: "Smart irrigation with soil-moisture prediction", tags: ["Embedded & IoT", "Agriculture", "Sensors"], difficulty: "Intermediate", capacity: 3, programs: CS, minGpa: 2.3, requiredCourses: [["CSEN 701", "C"]],
    description: "A battery-powered controller waters a field only when needed, using soil-moisture readings and a short-term weather forecast. The student designs the sensor node and the control rule, then measures the water saved against a timer-based schedule." },
  { supervisor: "farouk", title: "Wearable fall detection with on-device inference", tags: ["Embedded & IoT", "Healthcare", "Artificial Intelligence"], difficulty: "Advanced", capacity: 2, programs: CS, minGpa: 2.8, requiredCourses: [["CSEN 701", "B"], ["CSEN 702", "C"]],
    description: "Detect falls from an accelerometer on a wearable that has very little memory, without sending data to a phone. The student collects motion data, builds a small model that fits the device, and tests false alarms during everyday movement." },
  { supervisor: "badawy", title: "Mesh network for campus air-quality sensing", tags: ["Embedded & IoT", "Networks & Cloud", "Sensors"], difficulty: "Intermediate", capacity: 2, programs: CS, minGpa: 2.3, requiredCourses: [["CSEN 503", "C"], ["CSEN 701", "C"]],
    description: "Deploy a handful of air-quality sensors that relay readings across campus through a low-power mesh. The student handles routing when a node drops out, builds a dashboard, and evaluates how reliable delivery stays as nodes are added." },

  // Media & Graphics
  { supervisor: "elwy", title: "Real-time sign-language to text on mobile", tags: ["Media & Graphics", "Computer Vision", "Accessibility"], difficulty: "Advanced", capacity: 2, programs: DMET, minGpa: 2.7, requiredCourses: [["DMET 901", "B"]],
    description: "Recognise a small vocabulary of sign-language gestures from the phone camera and show them as text in real time. The student builds the hand-tracking pipeline, trains the classifier, and tests it with signers for speed and accuracy under different lighting." },
  { supervisor: "elwy", title: "Procedural city generator for games", tags: ["Media & Graphics", "Games", "Procedural Generation"], difficulty: "Intermediate", capacity: 2, programs: DMET, minGpa: 2.3, requiredCourses: [["DMET 502", "C"]],
    description: "Generate believable city layouts and buildings from a few rules and a random seed. The student builds the generator, adds controls for density and style, and compares generated maps with hand-made ones in a short player survey." },
  { supervisor: "elwy", title: "Audio-reactive visuals for live performance", tags: ["Media & Graphics", "Audio", "Visualization"], difficulty: "Introductory", capacity: 2, programs: DMET, minGpa: 2.0, requiredCourses: [["DMET 603", "D"]],
    description: "Turn live music into animated visuals that react to rhythm and pitch. The student analyses the audio signal, maps it to graphics, and tests the system at a live event with performers and an audience." },
  { supervisor: "fathalla", title: "Low-light video enhancement for security cameras", tags: ["Media & Graphics", "Computer Vision", "Video"], difficulty: "Advanced", capacity: 2, programs: DMET, minGpa: 2.8, requiredCourses: [["DMET 901", "B"], ["DMET 603", "C"]],
    description: "Make night-time camera footage clearer without amplifying the noise. The student compares classical enhancement with a learned model and measures the result with standard quality scores and a viewer study." },

  // Software Engineering
  { supervisor: "ragab", title: "Automatic test generation for REST APIs", tags: ["Software Engineering", "Testing", "Web"], difficulty: "Intermediate", capacity: 2, programs: CS, minGpa: 2.3, requiredCourses: [["CSEN 603", "C"]],
    description: "Read an API description and generate tests that find real bugs. The student builds the generator, runs it on open-source services, and reports how many defects it finds compared with the tests the projects already have." },
  { supervisor: "ragab", title: "Visualising technical debt in student repositories", tags: ["Software Engineering", "Visualization", "Education"], difficulty: "Introductory", capacity: 3, programs: BOTH, minGpa: 2.0, requiredCourses: [["CSEN 603", "D"]],
    description: "Analyse the commit history and code of course projects and show where the maintenance cost is building up. The student defines a few clear measures, builds the visual report, and checks with instructors whether it points at the real problem areas." },

  // Networks & Cloud
  { supervisor: "badawy", title: "Cost-aware autoscaling for a small cloud service", tags: ["Networks & Cloud", "Performance", "Software Engineering"], difficulty: "Intermediate", capacity: 2, programs: CS, minGpa: 2.5, requiredCourses: [["CSEN 602", "C"], ["CSEN 503", "C"]],
    description: "Scale a small web service up and down to meet demand at the lowest cloud cost. The student builds a load generator, compares threshold rules with a predictive scaler, and reports cost against missed requests." },
  { supervisor: "zaher", title: "Detecting anomalies in campus network traffic", tags: ["Networks & Cloud", "Cybersecurity", "Data & Analytics"], difficulty: "Advanced", capacity: 1, programs: CS, minGpa: 2.7, requiredCourses: [["CSEN 503", "B"], ["CSEN 703", "C"]],
    description: "Learn what normal traffic looks like on a campus network and flag the unusual: scans, floods and strange new devices. The student builds the pipeline on recorded traffic and evaluates alerts for usefulness, not just accuracy." },

  // Data & Analytics
  { supervisor: "sorour", title: "Recommending elective courses from past cohorts", tags: ["Data & Analytics", "Education", "Recommender Systems"], difficulty: "Intermediate", capacity: 3, programs: BOTH, minGpa: 2.3, requiredCourses: [["CSEN 604", "C"]],
    description: "Suggest elective courses that students with a similar record enjoyed and did well in. The student builds the recommender on anonymised past results, checks for unfair patterns, and tests the suggestions with current students." },

  { supervisor: "ragab", title: "Query performance advisor for relational databases", tags: ["Data & Analytics", "Software Engineering", "Databases"], difficulty: "Advanced", capacity: 1, programs: CS, minGpa: 2.8, requiredCourses: [["CSEN 604", "B"], ["CSEN 703", "C"]],
    description: "Recommend indexes and query rewrites for a slow relational database. The student builds a tool that reads a query log, finds the costly queries, tests the suggested changes on a copy of the data, and reports the speed-up and the extra storage it costs." },
];
