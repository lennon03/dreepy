pluginManagement {
    repositories {
        if (System.getenv("MAVEN_MIRROR") != null) maven("https://maven-central.storage-download.googleapis.com/maven2")
        gradlePluginPortal()
        mavenCentral()
    }
}
dependencyResolutionManagement {
    repositories {
        if (System.getenv("MAVEN_MIRROR") != null) maven("https://maven-central.storage-download.googleapis.com/maven2")
        mavenCentral()
    }
}
rootProject.name = "head-phone"
