#include "../src/tx.hpp"
#include <iostream>
using namespace talva;
template<class F> void rejects(F f){try{f();}catch(const std::runtime_error&){return;}throw std::runtime_error("accepted bad input");}
#ifdef _WIN32
int wmain(int argc,wchar_t** argv){
#else
int main(int argc,char** argv){
#endif
    require(argc==2);
    auto path=fs::path(argv[1]);
    Seed seed,copy;
    random_bytes(seed.value.data(),32);
    Secret<32> password;random_bytes(password.value.data(),32);
    auto pass=password.value.data();
    const auto id=persist_verified(path,seed,pass,32);
    auto b=read_vault(path);
    require(b!=seal(seed,pass,32));
    rejects([&]{write_new(path,b);});
    rejects([&]{seal(seed,pass,11);});
    rejects([&]{unseal(b,pass,31,copy);});
    for(auto offset:{0,5,8,24,36,83}){
        b.at(offset)^=1;rejects([&]{unseal(b,pass,32,copy);});b.at(offset)^=1;
    }
    b.push_back(0);rejects([&]{unseal(b,pass,32,copy);});b.pop_back();
    unseal(b,pass,32,copy);
    auto key=from_seed(copy);require(account(key)==id);
    Bytes message{'T','L','V','/','t','e','s','t'};
    auto signature=sign_verified(key,message);
    std::cout<<hex(public_key(key))<<"\n"<<hex(message)<<"\n"<<hex(signature)<<"\n"<<id<<"\n";
    auto genesis=std::string(64,'a'),recipient=std::string(64,'b');
    auto body=R"(["talva-tx","1","talva-devnet-1","771811",")"+genesis+
        R"(","transfer",")"+id+R"(","0x)"+id.substr(24)+R"(","ml-dsa-65","1","1","100",")"+recipient+
        R"(","1000000000000000001","","100000","1","0",""])";
    auto r=review(body,genesis,id);
    require(r.describe().find("1.000000000000000001 TLV")!=std::string::npos);
    rejects([&]{review(body+" ",genesis,id);});
    rejects([&]{review(body,recipient,id);});
    rejects([&]{review(body,genesis,recipient);});
    rejects([&]{review(body.replace(body.find("transfer"),8,"arbitrary"),genesis,id);});
    const auto token=R"(["talva-tx","1","talva-devnet-1","771811",")"+genesis+
        R"(","evm-call",")"+id+R"(","0x)"+id.substr(24)+R"(","ml-dsa-65","1","1","100","0x)"+std::string(40,'c')+
        R"(","0","a9059cbb)"+std::string(24,'0')+recipient.substr(24)+std::string(63,'0')+R"(1","100000","1","0",""])";
    rejects([&]{review(token,genesis,id);});
    std::cout<<signed_wire(key,r)<<"\n";
    Seed known;for(int i=0;i<32;i++)known.value[i]=static_cast<Byte>(i); // publicly known test vector only
    std::cout<<account(from_seed(known))<<"\n";
}
