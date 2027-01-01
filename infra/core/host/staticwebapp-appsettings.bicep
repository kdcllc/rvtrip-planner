// Resource-group-scoped module: Static Web App application settings.
// Declares no outputs: nested-deployment outputs are stored in ARM deployment history.

@description('Name of the existing Static Web App')
param staticSiteName string

@description('Name of the existing Communication Services resource')
param communicationServiceName string

param sqlServerFqdn string
param sqlDatabaseName string
param sqlAdminLogin string
param appBaseUrl string
param acsSenderAddress string

@secure()
param sqlAdminPassword string
@secure()
param sessionSecret string

param adminEmails string

@secure()
param eiaApiKey string = ''

@secure()
param ridbApiKey string = ''

resource site 'Microsoft.Web/staticSites@2023-01-01' existing = {
  name: staticSiteName
}

resource acs 'Microsoft.Communication/communicationServices@2023-04-01' existing = {
  name: communicationServiceName
}

resource appSettings 'Microsoft.Web/staticSites/config@2023-01-01' = {
  parent: site
  name: 'appsettings'
  properties: union({
    // Short timeout so a failed connect surfaces inside the 45 s request ceiling.
    SQL_CONNECTION_STRING: 'Server=tcp:${sqlServerFqdn},1433;Database=${sqlDatabaseName};User ID=${sqlAdminLogin};Password=${sqlAdminPassword};Encrypt=true;TrustServerCertificate=false;Connection Timeout=30;'
    SESSION_SECRET: sessionSecret
    ACS_CONNECTION_STRING: acs.listKeys().primaryConnectionString
    APP_BASE_URL: appBaseUrl
    ACS_SENDER_ADDRESS: acsSenderAddress
    ADMIN_EMAILS: adminEmails
  }, empty(eiaApiKey) ? {} : { EIA_API_KEY: eiaApiKey }, empty(ridbApiKey) ? {} : { RIDB_API_KEY: ridbApiKey })
}
