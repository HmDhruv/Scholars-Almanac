/**
 * The curated course library described in the report (Chapter 3.2.1):
 * sixteen recognised undergraduate courses, each with a symbol, a
 * description, five modules of topics, and four learning resources —
 * plus alias resolution and a generic five-module fallback.
 */

const COURSE_TEMPLATES = {
  java: {
    name: 'Java Programming',
    symbol: '☕',
    desc: 'Object-oriented programming, the collections framework and the JVM — the workhorse language of the engineering curriculum.',
    modules: [
      { title: 'Core Syntax & Object Orientation', topics: ['Data types, operators and control flow', 'Classes, objects and constructors', 'Inheritance, overriding and polymorphism', 'Interfaces, abstract classes and encapsulation'] },
      { title: 'Collections & Generics', topics: ['List, Set and Map interfaces', 'ArrayList, LinkedList and HashMap internals', 'Generics, wildcards and type erasure', 'Iterators, comparators and the Collections API'] },
      { title: 'Exception Handling & I/O', topics: ['try / catch / finally and the checked-unchecked split', 'Writing and propagating custom exceptions', 'Streams, buffered readers and NIO.2 files', 'Serialization and the Serializable marker'] },
      { title: 'Concurrency & the JVM', topics: ['Threads, Runnable and the life cycle', 'synchronized, volatile and locks', 'ExecutorService and the java.util.concurrent pool', 'Garbage collection and JVM memory regions'] },
      { title: 'Build, Persist, Test', topics: ['Maven / Gradle builds and dependencies', 'JDBC against a relational database', 'Records, switch expressions and text blocks', 'JUnit testing and the red-green cycle'] },
    ],
    resources: [
      { kind: 'youtube', label: 'freeCodeCamp — Java Course', url: 'https://www.youtube.com/@freecodecamp' },
      { kind: 'youtube', label: 'Derek Banas — Java Tutorials', url: 'https://www.youtube.com/user/derekbanas' },
      { kind: 'web', label: 'Oracle Java Documentation', url: 'https://docs.oracle.com/en/java/' },
      { kind: 'web', label: 'GeeksforGeeks — Java', url: 'https://www.geeksforgeeks.org/java/' },
    ],
  },

  python: {
    name: 'Python Programming',
    symbol: '🐍',
    desc: 'Clean, expressive scripting — from core language mechanics to the data-science stack the rest of the degree leans on.',
    modules: [
      { title: 'Language Foundations', topics: ['Types, slicing and string formatting', 'Lists, tuples, dicts and sets', 'Comprehensions and generators', 'Functions, *args and keyword arguments'] },
      { title: 'Objects & Modules', topics: ['Classes, dunder methods and inheritance', 'Dataclasses and property decorators', 'Modules, packages and virtual environments', 'Errors, exceptions and context managers'] },
      { title: 'Files, Data & APIs', topics: ['File handling and JSON / CSV modules', 'Requests and REST API consumption', 'Regular expressions', 'Logging and debugging with the debugger'] },
      { title: 'Data Wrangling', topics: ['NumPy arrays and vectorised operations', 'pandas DataFrames and groupby', 'Cleaning, merging and reshaping data', 'Matplotlib and seaborn visualisation'] },
      { title: 'Automation & Testing', topics: ['List and recursive problem solving', 'Decorators and first-class functions', 'unittest / pytest patterns', 'Scripting everyday automation'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Tech With Tim — Python', url: 'https://www.youtube.com/@TechWithTim' },
      { kind: 'youtube', label: 'freeCodeCamp — Python Course', url: 'https://www.youtube.com/@freecodecamp' },
      { kind: 'web', label: 'Official Python Documentation', url: 'https://docs.python.org/3/' },
      { kind: 'web', label: 'Programiz — Python Tutorial', url: 'https://www.programiz.com/python-programming' },
    ],
  },

  'c++': {
    name: 'C++ Programming',
    symbol: '⚙️',
    desc: 'Systems-level control with object orientation — the language of competitive programming, engines and embedded work.',
    modules: [
      { title: 'Core Language', topics: ['Types, references and const-correctness', 'Functions, overloading and default arguments', 'Arrays, strings and std::string', 'Structs, classes and constructors'] },
      { title: 'Object Orientation & RAII', topics: ['Inheritance and virtual dispatch', 'Copy / move semantics and rule of five', 'RAII and destructors', 'Operator overloading'] },
      { title: 'Memory & Pointers', topics: ['Stack vs heap allocation', 'smart pointers: unique_ptr and shared_ptr', 'Dynamic arrays and vector growth', 'Undefined behaviour and buffer overruns'] },
      { title: 'STL & Templates', topics: ['vector, deque and list', 'map, unordered_map and sets', 'iterators and algorithms', 'function templates and classes'] },
      { title: 'Modern C++ & Application', topics: ['Lambdas and std::function', 'auto, range-for and structured bindings', 'File I/O and streams', 'Multi-threading with std::thread'] },
    ],
    resources: [
      { kind: 'youtube', label: 'The Cherno — C++', url: 'https://www.youtube.com/@TheCherno' },
      { kind: 'youtube', label: 'freeCodeCamp — C++ Course', url: 'https://www.youtube.com/@freecodecamp' },
      { kind: 'web', label: 'cppreference', url: 'https://en.cppreference.com/w/' },
      { kind: 'web', label: 'LearnCpp.com', url: 'https://www.learncpp.com/' },
    ],
  },

  c: {
    name: 'C Programming',
    symbol: '🔧',
    desc: 'The minimal, close-to-the-metal language that underpins operating systems, compilers and everything after it.',
    modules: [
      { title: 'Fundamentals', topics: ['Data types, printf and scanf', 'Operators and type conversion', 'Control flow and loops', 'Functions and scope'] },
      { title: 'Arrays & Strings', topics: ['One- and two-dimensional arrays', 'Null-terminated character arrays', 'Common string functions', 'Pointer–array equivalence'] },
      { title: 'Pointers & Memory', topics: ['Address-of and dereference', 'Pointer arithmetic', 'malloc, calloc and free', 'Dynamic memory patterns and leaks'] },
      { title: 'Structures & Files', topics: ['struct, typedef and nesting', 'Linked lists with pointers', 'File handling with FILE*', 'Preprocessor macros and includes'] },
      { title: 'Applied C', topics: ['Recursion and classic problems', 'Command-line arguments', 'Modular compilation and Makefiles', 'Debugging with gdb'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Neso Academy — C Programming', url: 'https://www.youtube.com/@nesoacademy' },
      { kind: 'youtube', label: 'freeCodeCamp — C Course', url: 'https://www.youtube.com/@freecodecamp' },
      { kind: 'web', label: 'cppreference — C', url: 'https://en.cppreference.com/w/c' },
      { kind: 'web', label: 'Programiz — C Tutorial', url: 'https://www.programiz.com/c-programming' },
    ],
  },

  javascript: {
    name: 'JavaScript',
    symbol: '📜',
    desc: 'The language of the browser — asynchronous execution, the DOM, and the runtime behind every modern web app.',
    modules: [
      { title: 'Language Core', topics: ['let / const, coercion and truthiness', 'Functions, closures and scope', 'Arrays and the array methods', 'Objects, destructuring and spread'] },
      { title: 'Asynchronous JavaScript', topics: ['The event loop and task queue', 'Promises and chaining', 'async / await and error handling', 'fetch and network requests'] },
      { title: 'DOM & Events', topics: ['Selecting and creating elements', 'Event delegation and bubbling', 'Forms and validation', 'Animation with CSS + JS'] },
      { title: 'Modern Patterns', topics: ['Modules: import and export', 'Classes and prototypes', 'localStorage and JSON', 'Debugging in DevTools'] },
      { title: 'Runtime & Ecosystem', topics: ['Node.js and npm basics', 'Module bundlers and transpilers', 'Testing with a simple harness', 'Performance and memory hygiene'] },
    ],
    resources: [
      { kind: 'youtube', label: 'The Coding Train', url: 'https://www.youtube.com/@thecodingtrain' },
      { kind: 'youtube', label: 'Fireship', url: 'https://www.youtube.com/@Fireship' },
      { kind: 'web', label: 'MDN JavaScript Guide', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide' },
      { kind: 'web', label: 'JavaScript.info', url: 'https://javascript.info/' },
    ],
  },

  'data structures': {
    name: 'Data Structures',
    symbol: '🧱',
    desc: 'The shapes in which data is organised — arrays to graphs — and why the choice decides whether a program is fast or not.',
    modules: [
      { title: 'Linear Structures', topics: ['Arrays and dynamic arrays', 'Singly and doubly linked lists', 'Stacks and their applications', 'Queues, deques and circular queues'] },
      { title: 'Trees & Heaps', topics: ['Binary tree traversals', 'BST insert, delete and search', 'AVL / balanced trees', 'Binary heaps and priority queues'] },
      { title: 'Hashing & Sets', topics: ['Hash functions and collision handling', 'Chaining vs open addressing', 'Load factor and rehashing', 'Sets and multisets'] },
      { title: 'Graphs & Advanced', topics: ['Adjacency matrix and list', 'BFS and DFS traversal', 'Minimum spanning trees', 'Shortest-path structures'] },
      { title: 'Selection & Analysis', topics: ['Time and space complexity review', 'Cache locality and array vs list', 'Choosing a structure for the problem', 'Implementing structures from scratch'] },
    ],
    resources: [
      { kind: 'youtube', label: 'mycodeschool', url: 'https://www.youtube.com/@mycodeschool' },
      { kind: 'youtube', label: 'Abdul Bari — Data Structures', url: 'https://www.youtube.com/@AbdulBari' },
      { kind: 'web', label: 'GeeksforGeeks — Data Structures', url: 'https://www.geeksforgeeks.org/data-structures/' },
      { kind: 'web', label: 'Wikipedia — Data structure', url: 'https://en.wikipedia.org/wiki/Data_structure' },
    ],
  },

  algorithms: {
    name: 'Algorithms',
    symbol: '🧮',
    desc: 'Design and analysis of algorithms — complexity, sorting, searching and the classic problem-solving toolkit.',
    modules: [
      { title: 'Analysis Foundations', topics: ['Asymptotic notation: O, Ω, Θ', 'Best, worst and average case', 'Recurrence relations', 'Amortised analysis'] },
      { title: 'Sorting & Searching', topics: ['Bubble, selection and insertion sort', 'Merge sort and quicksort', 'Counting and radix sort', 'Binary search on sorted data'] },
      { title: 'Divide & Conquer, Greedy', topics: ['Strassen and closest-pair ideas', 'Greedy choice and optimal substructure', 'Huffman and activity selection', 'Fractional knapsack'] },
      { title: 'Dynamic Programming', topics: ['Overlapping subproblems and memoisation', '0/1 knapsack and LIS', 'Matrix chain multiplication', 'DP on grids and strings'] },
      { title: 'Graph Algorithms', topics: ['Topological sorting', "Dijkstra's and Bellman–Ford", 'Floyd–Warshall', 'Union–find and Kruskal'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Abdul Bari — Algorithms', url: 'https://www.youtube.com/@AbdulBari' },
      { kind: 'youtube', label: 'CS Dojo', url: 'https://www.youtube.com/@CSDojo' },
      { kind: 'web', label: 'MIT OpenCourseWare — Algorithms', url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/' },
      { kind: 'web', label: 'VisuAlgo — Visualising Algorithms', url: 'https://visualgo.net/' },
    ],
  },

  'operating systems': {
    name: 'Operating Systems',
    symbol: '🖥️',
    desc: 'Processes, memory and file systems — how a machine shares itself between programs without falling apart.',
    modules: [
      { title: 'OS Foundations', topics: ['Kernel, user mode and system calls', 'Batch, multiprogramming and time-sharing', 'OS structure and virtual machines', 'Types of operating systems'] },
      { title: 'Processes & Concurrency', topics: ['Process states and the PCB', 'Threads and multithreading models', 'CPU scheduling algorithms', 'Context switching overhead'] },
      { title: 'Synchronisation', topics: ['Critical-section problem', 'Semaphores and mutexes', 'Classic problems: producer-consumer, readers-writers', 'Deadlock: conditions, avoidance, detection'] },
      { title: 'Memory Management', topics: ['Contiguous allocation and fragmentation', 'Paging and segmentation', 'Virtual memory and page replacement', 'Thrashing and working-set model'] },
      { title: 'Storage & File Systems', topics: ['Disk scheduling algorithms', 'File organisation and directories', 'Inodes and free-space management', 'RAID and journaling'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Gate Smashers', url: 'https://www.youtube.com/@GateSmashers' },
      { kind: 'youtube', label: 'Neso Academy — Operating Systems', url: 'https://www.youtube.com/@nesoacademy' },
      { kind: 'web', label: 'Wikipedia — Operating system', url: 'https://en.wikipedia.org/wiki/Operating_system' },
      { kind: 'web', label: 'GeeksforGeeks — Operating Systems', url: 'https://www.geeksforgeeks.org/operating-systems/' },
    ],
  },

  dbms: {
    name: 'DBMS',
    symbol: '🗄️',
    desc: 'Relational modelling, SQL and transaction theory — turning messy real-world data into something queryable and consistent.',
    modules: [
      { title: 'Data Models', topics: ['ER diagrams and entity sets', 'Relational model and keys', 'Relational algebra basics', 'Schema design and normalisation intro'] },
      { title: 'SQL', topics: ['DDL: create, alter, drop', 'DML: select, join, group by', 'Subqueries and set operations', 'Views, indexes and triggers'] },
      { title: 'Normalisation', topics: ['Functional dependencies', '1NF, 2NF and 3NF', 'BCNF and decomposition loss', 'Denormalisation trade-offs'] },
      { title: 'Transactions & Concurrency', topics: ['ACID properties', 'Serializability and conflict equivalence', 'Locking and two-phase locking', 'Timestamp and MVCC scheduling'] },
      { title: 'Storage & Recovery', topics: ['B+ tree indexing', 'Hashing and query processing', 'Write-ahead logging and checkpoints', 'Failure recovery and backup'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Gate Smashers — DBMS', url: 'https://www.youtube.com/@GateSmashers' },
      { kind: 'youtube', label: 'Jenny\'s Lectures — DBMS', url: 'https://www.youtube.com/@JennyslecturesCSIT' },
      { kind: 'web', label: 'PostgreSQL Documentation', url: 'https://www.postgresql.org/docs/' },
      { kind: 'web', label: 'W3Schools — SQL', url: 'https://www.w3schools.com/sql/' },
    ],
  },

  'computer networks': {
    name: 'Computer Networks',
    symbol: '🌐',
    desc: 'From physical signal to application protocol — how packets find their way across a planet in milliseconds.',
    modules: [
      { title: 'Foundations & Physical Layer', topics: ['Network types, LAN/WAN and topologies', 'Circuit vs packet switching', 'Transmission media and bandwidth', 'Multiplexing and modulation'] },
      { title: 'Data Link Layer', topics: ['Framing and error detection', 'Stop-and-wait and sliding window', 'MAC addressing and Ethernet', 'CSMA/CD and switches'] },
      { title: 'Network Layer', topics: ['IPv4 addressing and subnetting', 'IPv6 and NAT', 'Routing: distance vector and link state', 'ICMP and ARP'] },
      { title: 'Transport Layer', topics: ['TCP three-way handshake', 'Flow control and congestion control', 'UDP and its use cases', 'Port numbers and sockets'] },
      { title: 'Application & Security', topics: ['HTTP/HTTPS and DNS', 'Email, FTP and DHCP', 'TLS and symmetric encryption basics', 'Firewalls and common attacks'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Neso Academy — Computer Networks', url: 'https://www.youtube.com/@nesoacademy' },
      { kind: 'youtube', label: 'Gate Smashers — CN', url: 'https://www.youtube.com/@GateSmashers' },
      { kind: 'web', label: 'Wikipedia — Computer network', url: 'https://en.wikipedia.org/wiki/Computer_network' },
      { kind: 'web', label: 'GeeksforGeeks — Computer Networks', url: 'https://www.geeksforgeeks.org/computer-network-tutorials/' },
    ],
  },

  mathematics: {
    name: 'Engineering Mathematics',
    symbol: '∑',
    desc: 'Calculus, linear algebra and probability — the notation the rest of the degree is written in.',
    modules: [
      { title: 'Differential Calculus', topics: ['Limits, continuity and L\'Hôpital', 'Differentiation rules and implicit diff.', 'Mean value theorem and applications', 'Partial derivatives and gradients'] },
      { title: 'Integral Calculus', topics: ['Indefinite and definite integration', 'Substitution and integration by parts', 'Multiple integrals', 'Applications: area, volume, work'] },
      { title: 'Linear Algebra', topics: ['Matrices, determinants and rank', 'Systems of equations and consistency', 'Eigenvalues and eigenvectors', 'Vector spaces and basis'] },
      { title: 'Differential Equations', topics: ['First-order ODEs', 'Linear ODEs with constant coefficients', 'Cauchy–Euler and variable coefficients', 'Applications to physical systems'] },
      { title: 'Probability & Statistics', topics: ['Combinatorics and counting', 'Random variables and distributions', 'Expectation, variance and Bayes', 'Hypothesis testing basics'] },
    ],
    resources: [
      { kind: 'youtube', label: '3Blue1Brown', url: 'https://www.youtube.com/@3blue1brown' },
      { kind: 'youtube', label: 'The Organic Chemistry Tutor — Maths', url: 'https://www.youtube.com/@TheOrganicChemistryTutor' },
      { kind: 'web', label: 'Khan Academy — Math', url: 'https://www.khanacademy.org/math' },
      { kind: 'web', label: 'MIT OpenCourseWare — Mathematics', url: 'https://ocw.mit.edu/' },
    ],
  },

  physics: {
    name: 'Engineering Physics',
    symbol: '⚛️',
    desc: 'Mechanics, waves, optics and modern physics — the models that describe the physical world the engineer builds in.',
    modules: [
      { title: 'Mechanics', topics: ['Vectors, kinematics and Newton\'s laws', 'Work, energy and power', 'Rotational dynamics and torque', 'Collisions and conservation laws'] },
      { title: 'Oscillations & Waves', topics: ['SHM and the pendulum', 'Damped and forced oscillations', 'Wave equation and superposition', 'Sound, beats and Doppler effect'] },
      { title: 'Optics', topics: ['Reflection and refraction', 'Lenses, mirrors and ray diagrams', 'Interference and thin films', 'Diffraction and polarisation'] },
      { title: 'Electricity & Magnetism', topics: ['Coulomb\'s law and fields', 'Capacitors and dielectrics', 'Current, resistance and Kirchhoff\'s laws', 'Electromagnetic induction'] },
      { title: 'Modern Physics', topics: ['Special relativity postulates', 'Photoelectric effect and photons', 'Bohr model and quantum numbers', 'Nuclear fission, fusion and radioactivity'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Khan Academy', url: 'https://www.youtube.com/@khanacademy' },
      { kind: 'youtube', label: 'The Organic Chemistry Tutor — Physics', url: 'https://www.youtube.com/@TheOrganicChemistryTutor' },
      { kind: 'web', label: 'Khan Academy — Physics', url: 'https://www.khanacademy.org/science/physics' },
      { kind: 'web', label: 'HyperPhysics', url: 'http://hyperphysics.phy-astr.gsu.edu/hbase/hframe.html' },
    ],
  },

  chemistry: {
    name: 'Engineering Chemistry',
    symbol: '🧪',
    desc: 'Structure, bonding, reaction kinetics and electrochemistry — the material science behind every device and process.',
    modules: [
      { title: 'Atomic Structure & Bonding', topics: ['Quantum numbers and orbitals', 'Periodic trends and ionisation energy', 'Ionic, covalent and metallic bonding', 'VSEPR and hybridisation'] },
      { title: 'Electrochemistry', topics: ['Redox reactions and oxidation states', 'Galvanic and electrolytic cells', 'Nernst equation and cell potential', 'Corrosion and its inhibition'] },
      { title: 'Thermodynamics & Kinetics', topics: ['Enthalpy, entropy and Gibbs energy', 'Hess\'s law and bond energies', 'Rate laws and order of reaction', 'Arrhenius equation and catalysis'] },
      { title: 'Solutions & Phase Behaviour', topics: ['Colligative properties', 'Raoult\'s law and activity', 'Phase diagrams', 'Surface tension and colloids'] },
      { title: 'Applied & Materials', topics: ['Polymers and their classification', 'Water treatment and hardness', 'Fuels, combustion and calorific value', 'Nanomaterials and semiconductors'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Khan Academy — Chemistry', url: 'https://www.khanacademy.org/science/chemistry' },
      { kind: 'youtube', label: 'CrashCourse Chemistry', url: 'https://www.youtube.com/@CrashCourse' },
      { kind: 'web', label: 'PubChem', url: 'https://pubchem.ncbi.nlm.nih.gov/' },
      { kind: 'web', label: 'Wikipedia — Chemistry', url: 'https://en.wikipedia.org/wiki/Chemistry' },
    ],
  },

  'machine learning': {
    name: 'Machine Learning',
    symbol: '🤖',
    desc: 'Supervised, unsupervised and evaluation practice — models that learn patterns instead of being told them.',
    modules: [
      { title: 'Foundations', topics: ['What learning problem is this?', 'Features, labels and train/test split', 'Bias–variance trade-off', 'Loss functions and gradient descent'] },
      { title: 'Supervised Learning', topics: ['Linear and logistic regression', 'Decision trees and random forests', 'k-NN and support vector machines', 'Regularisation: L1, L2 and dropout'] },
      { title: 'Unsupervised Learning', topics: ['k-means and hierarchical clustering', 'PCA and dimensionality reduction', 'Association rules', 'Density-based clustering'] },
      { title: 'Evaluation & Tuning', topics: ['Confusion matrix and ROC/AUC', 'Cross-validation strategies', 'Hyperparameter search', 'Handling imbalanced data'] },
      { title: 'Neural Networks & Practice', topics: ['Perceptron and multi-layer networks', 'Backpropagation and activations', 'Feature engineering', 'Deploying a model and monitoring'] },
    ],
    resources: [
      { kind: 'youtube', label: 'StatQuest with Josh Starmer', url: 'https://www.youtube.com/@statquest' },
      { kind: 'youtube', label: 'sentdex — Machine Learning', url: 'https://www.youtube.com/@sentdex' },
      { kind: 'web', label: 'scikit-learn Documentation', url: 'https://scikit-learn.org/stable/' },
      { kind: 'web', label: 'Kaggle Learn', url: 'https://www.kaggle.com/learn' },
    ],
  },

  'web development': {
    name: 'Web Development',
    symbol: '🧩',
    desc: 'HTML, CSS and JavaScript to a working full stack — markup, layout, state and the request–response cycle.',
    modules: [
      { title: 'Markup & Structure', topics: ['Semantic HTML5 elements', 'Forms, inputs and validation', 'Accessibility and alt text', 'Document outline and meta tags'] },
      { title: 'Styling & Layout', topics: ['The cascade, specificity and custom properties', 'Flexbox', 'CSS Grid', 'Responsive design and media queries'] },
      { title: 'Behaviour & State', topics: ['DOM selection and events', 'Async fetch and APIs', 'Client-side state patterns', 'localStorage and cookies'] },
      { title: 'Backend Basics', topics: ['HTTP methods and status codes', 'Routing and middleware', 'Relational schema design', 'Sessions, JWT and auth flow'] },
      { title: 'Tooling & Deployment', topics: ['npm and package management', 'Version control with git', 'Build tools and bundlers', 'Deploying and environment variables'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Traversy Media', url: 'https://www.youtube.com/@TraversyMedia' },
      { kind: 'youtube', label: 'freeCodeCamp — Web Development', url: 'https://www.youtube.com/@freecodecamp' },
      { kind: 'web', label: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/docs/Web' },
      { kind: 'web', label: 'The Odin Project', url: 'https://www.theodinproject.com/' },
    ],
  },

  'english literature': {
    name: 'English Literature',
    symbol: '🖋️',
    desc: 'Close reading, literary devices and the essay — the tools for interpreting texts and arguing about them in writing.',
    modules: [
      { title: 'Reading Closely', topics: ['Narrator, point of view and tone', 'Imagery, symbol and motif', 'Structure: stanza, scene, chapter', 'Irony and ambiguity'] },
      { title: 'Poetry', topics: ['Meter, foot and caesura', 'Rhyme scheme and form', 'Figures of speech', 'Reading a poem aloud'] },
      { title: 'Prose & Drama', topics: ['Characterisation and conflict', 'Setting and period', 'Dialogue and subtext', 'Tragedy and comic structure'] },
      { title: 'Movements & Context', topics: ['Romanticism and Victorianism', 'Modernism and stream of consciousness', 'Postcolonial readings', 'Literary theory essentials'] },
      { title: 'Writing & Argument', topics: ['Thesis and paragraph structure', 'Quoting and paraphrasing', 'Close-reading essay craft', 'Citation and academic honesty'] },
    ],
    resources: [
      { kind: 'youtube', label: 'CrashCourse Literature', url: 'https://www.youtube.com/@CrashCourse' },
      { kind: 'youtube', label: 'TED-Ed', url: 'https://www.youtube.com/@TEDEd' },
      { kind: 'web', label: 'Project Gutenberg', url: 'https://www.gutenberg.org/' },
      { kind: 'web', label: 'SparkNotes', url: 'https://www.sparknotes.com/' },
    ],
  },

  history: {
    name: 'History',
    symbol: '📜',
    desc: 'Empires, revolutions and the modern world — chronology, causation and how to weigh evidence from the past.',
    modules: [
      { title: 'Foundations of History', topics: ['Sources: primary and secondary', 'Chronology and periodisation', 'Cause, consequence and contingency', 'Historiography and bias'] },
      { title: 'Ancient & Classical Worlds', topics: ['Mesopotamia and the Indus valley', 'Classical Greece and Rome', 'Mauryan and Gupta India', 'Han China and the Silk Road'] },
      { title: 'Medieval & Early Modern', topics: ['Feudalism and the manor', 'The Islamic Golden Age', 'Renaissance and Reformation', 'Maritime exploration and trade'] },
      { title: 'Revolutions & Empire', topics: ['Industrial Revolution', 'American and French Revolutions', 'Colonialism and resistance', 'Nationalism and unification'] },
      { title: 'The Modern Century', topics: ['World War I and its aftermath', 'World War II and the Holocaust', 'Cold War and decolonisation', 'Globalisation and the present'] },
    ],
    resources: [
      { kind: 'youtube', label: 'CrashCourse World History', url: 'https://www.youtube.com/@CrashCourse' },
      { kind: 'youtube', label: 'Khan Academy — History', url: 'https://www.youtube.com/@khanacademy' },
      { kind: 'web', label: 'World History Encyclopedia', url: 'https://www.worldhistory.org/' },
      { kind: 'web', label: 'Wikipedia — History', url: 'https://en.wikipedia.org/wiki/History' },
    ],
  },
};

/** Common shorthand a student might type, mapped to canonical keys. */
const ALIASES = {
  dsa: 'data structures',
  ds: 'data structures',
  'data structure': 'data structures',
  'ds & algo': 'algorithms',
  algo: 'algorithms',
  algos: 'algorithms',
  os: 'operating systems',
  'operating system': 'operating systems',
  'computer organisation': 'operating systems',
  'cn': 'computer networks',
  'computer network': 'computer networks',
  networks: 'computer networks',
  ml: 'machine learning',
  aiml: 'machine learning',
  'ai ml': 'machine learning',
  'ai': 'machine learning',
  maths: 'mathematics',
  math: 'mathematics',
  'engineering mathematics': 'mathematics',
  'discrete mathematics': 'mathematics',
  'engg maths': 'mathematics',
  js: 'javascript',
  'es6': 'javascript',
  py: 'python',
  'python3': 'python',
  'cpp': 'c++',
  'c plus plus': 'c++',
  'c language': 'c',
  'programming in c': 'c',
  'programming in java': 'java',
  'oops': 'java',
  'wd': 'web development',
  'webdev': 'web development',
  'web dev': 'web development',
  'front end': 'web development',
  'full stack': 'web development',
  'dm': 'mathematics',
  'chem': 'chemistry',
  'engineering chemistry': 'chemistry',
  'eng chemistry': 'chemistry',
  'engineering physics': 'physics',
  'eng physics': 'physics',
  'engg physics': 'physics',
  'engl': 'english literature',
  'english': 'english literature',
  'technical english': 'english literature',
  'world history': 'history',
};

/**
 * Three-stage recognition: exact match → alias → loose substring (report §3.2.1).
 * Returns { key, template, recognized }.
 */
function lookupTemplate(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return { key: null, template: null, recognized: false };
  if (COURSE_TEMPLATES[key]) return { key, template: COURSE_TEMPLATES[key], recognized: true };
  if (ALIASES[key]) {
    const canonical = ALIASES[key];
    return { key: canonical, template: COURSE_TEMPLATES[canonical], recognized: true };
  }
  for (const k of Object.keys(COURSE_TEMPLATES)) {
    if (key.includes(k) || k.includes(key)) return { key: k, template: COURSE_TEMPLATES[k], recognized: true };
  }
  return { key: null, template: null, recognized: false };
}

/** Five-module scaffold so an unknown course still gets a study structure. */
function genericTemplate(rawName) {
  return {
    name: String(rawName || 'Untitled Course').trim(),
    symbol: '📘',
    desc: 'Not in the curated library — scaffolded with the universal five-module study framework so nothing goes untracked.',
    recognized: false,
    modules: [
      { title: 'Foundations', topics: ['Syllabus overview and unit weightage', 'Core vocabulary and notation', 'First principles of the subject', 'Collect past question papers'] },
      { title: 'Core Concepts', topics: ['Unit 1 essential topics', 'Unit 2 essential topics', 'Worked examples from the textbook', 'Summarise each unit in one page'] },
      { title: 'Mid-term Preparation', topics: ['Revisit units 1–3 weak spots', 'Practice previous mid-term questions', 'Timed answer writing', 'Clarify doubts with faculty'] },
      { title: 'Advanced Application', topics: ['Unit 4–5 advanced problems', 'Cross-topic application questions', 'Lab / assignment work', 'Teach a concept to a peer'] },
      { title: 'Final Revision', topics: ['Formula sheet and quick notes', 'Full-length mock paper', 'Revision of marked questions', 'Exam-day plan'] },
    ],
    resources: [
      { kind: 'youtube', label: 'Khan Academy', url: 'https://www.youtube.com/@khanacademy' },
      { kind: 'youtube', label: 'CrashCourse', url: 'https://www.youtube.com/@CrashCourse' },
      { kind: 'web', label: 'Coursera', url: 'https://www.coursera.org/' },
      { kind: 'web', label: 'MIT OpenCourseWare', url: 'https://ocw.mit.edu/' },
    ],
  };
}

module.exports = { COURSE_TEMPLATES, ALIASES, lookupTemplate, genericTemplate };
