plugins {
    id("com.android.application")
}

// En CI : -PversionCode=<nombre de commits touchant android/>. Une version plus grande = une mise à jour.
val code = providers.gradleProperty("versionCode").orNull?.toInt() ?: 1

val sharedServer = providers.gradleProperty("hubUrl").orNull ?: "https://maison.linv.dev"
val firstHouse = "https://home.linv.dev"

val keystore = providers.environmentVariable("ANDROID_KEYSTORE_FILE").orNull

android {
    namespace = "dev.linv.home"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.linv.home"
        minSdk = 26
        // Android n'accepte les mises à jour silencieuses que pour une cible récente : à relever chaque année.
        targetSdk = 36
        versionCode = code
        versionName = "1.$code"
        buildConfigField("String", "SHARED_SERVER", "\"${sharedServer.trimEnd('/')}\"")
        buildConfigField("String", "FIRST_HOUSE", "\"$firstHouse\"")
    }

    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = "maison"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        // Les nouvelles versions de bibliothèques ne doivent pas casser la CI.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.12.4")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.webkit:webkit:1.15.0")
    implementation("androidx.work:work-runtime:2.11.2")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    implementation("androidx.fragment:fragment:1.8.9")
    // Notifications : Web Push chiffré de bout en bout, reçu directement par les services Google Play avec
    // la clé VAPID du hub. Aucun projet Firebase à créer.
    implementation("org.unifiedpush.android:connector:3.3.6")
    implementation("org.unifiedpush.android:embedded-fcm-distributor:3.1.0")
}
