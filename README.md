# SpotlightAI

A modern AI-powered web application for enhancing low-light, shadowed, and dark images with intelligent detection and restoration workflow

## ✨ Overview

SpotlightAI is designed to improve image quality in challenging lighting conditions by combining intuitive UI, Firebase-backed authentication, and AI-driven analysis. The app helps users upload an image, detect faces or visual subjects, apply enhancement techniques, and compare the original and improved results side by side.

## 🚀 Features

- AI-assisted face and image detection
- Low-light and shadow enhancement workflows
- Interactive before/after comparison slider
- Secure sign-in and user authentication with Firebase
- Responsive design for desktop and mobile devices
- Cloud deployment through Firebase Hosting

## 🛠️ Tech Stack

- Frontend: HTML, CSS, JavaScript
- AI & Vision: TensorFlow.js, BlazeFace
- Backend Services: Firebase Authentication, Firestore, Storage, Hosting
- Functions: Firebase Cloud Functions (TypeScript)

## 📁 Project Structure

```text
.
├── css/                 # UI styling and responsive layouts
├── js/                  # Frontend logic for auth, camera, detection, and upload
├── functions/           # Firebase Functions source code
├── dataconnect/         # Firebase Data Connect configuration
├── index.html           # Main application entry point
├── firebase.json        # Firebase project configuration
├── firestore.rules     # Firestore security rules
└── README.md            # Project documentation
```

## ▶️ Demo

Visit the live demo here:

- https://spotlightai-9d083.web.app

## ⚙️ Getting Started

### Prerequisites

- Node.js and npm
- Firebase CLI
- A Firebase project

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/dakshghuge/spotlightAI.git
   cd spotlightAI
   ```

2. Install the Firebase CLI if needed:
   ```bash
   npm install -g firebase-tools
   ```

3. Install function dependencies:
   ```bash
   cd functions
   npm install
   ```

4. Run the app locally:
   ```bash
   firebase emulators:start
   ```

### Deployment

To deploy the latest version:

```bash
firebase deploy
```

## 🧪 Usage

1. Open the application in your browser.
2. Sign in or create an account.
3. Upload an image for analysis.
4. Review the enhanced result and compare it with the original.

## 🤝 Contributing

Contributions are welcome!

To contribute:

1. Fork the repository
2. Create a feature branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```
3. Commit your changes:
   ```bash
   git commit -m "Add your feature"
   ```
4. Push to your fork and open a pull request

## 📄 License

This project is licensed under the MIT License.

## 📬 Contact

For questions, feedback, or collaboration, please open an issue or reach out through the GitHub repository.
